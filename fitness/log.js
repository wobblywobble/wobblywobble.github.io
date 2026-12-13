// "Log" tab: add workouts and see one week at a time.
let selectedType = "running";
let weekStart = mondayOf(new Date());

function renderTypePicker() {
  const box = $("type-picker");
  box.replaceChildren();
  for (const [key, t] of Object.entries(TYPES)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "type-btn";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(key === selectedType));
    b.style.setProperty("--c", t.color);
    b.textContent = `${t.icon} ${t.label}`;
    b.addEventListener("click", () => { selectedType = key; renderTypePicker(); });
    box.appendChild(b);
  }
  document.querySelectorAll(".run-only").forEach((el) => (el.hidden = selectedType !== "running"));
}

$("w-unit").value = prefs.distanceUnit;
$("w-unit").addEventListener("change", () => (prefs.distanceUnit = $("w-unit").value));
$("w-date").value = toISO(new Date());

$("workout-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  const msg = $("form-msg");
  const isRun = selectedType === "running";
  const distance = $("w-distance").value;
  const row = {
    workout_date: $("w-date").value,
    type: selectedType,
    duration_min: $("w-duration").value ? Number($("w-duration").value) : null,
    distance: isRun && distance ? Number(distance) : null,
    distance_unit: isRun && distance ? $("w-unit").value : null,
    notes: $("w-notes").value.trim() || null,
  };
  btn.disabled = true;
  flash(msg, "Saving…");
  const { error } = await db.from("workouts").insert(row);
  btn.disabled = false;
  if (error) return flash(msg, friendlyError(error), true);
  flash(msg, "Saved ✅");
  stale.progress = true;
  $("w-duration").value = ""; $("w-distance").value = ""; $("w-notes").value = "";
  weekStart = mondayOf(parseISO(row.workout_date)); // jump to the week you just logged
  loadWeek();
});

$("prev-week").addEventListener("click", () => { weekStart = addDays(weekStart, -7); loadWeek(); });
$("next-week").addEventListener("click", () => { weekStart = addDays(weekStart, 7); loadWeek(); });
$("this-week").addEventListener("click", () => { weekStart = mondayOf(new Date()); loadWeek(); });

async function loadWeek() {
  const end = addDays(weekStart, 6);
  const sameYear = weekStart.getFullYear() === end.getFullYear();
  $("week-label").textContent =
    `${fmt(weekStart, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ` +
    `${fmt(end, { month: "short", day: "numeric", year: "numeric" })}`;
  $("this-week").hidden = toISO(weekStart) === toISO(mondayOf(new Date()));

  const { data, error } = await db
    .from("workouts")
    .select("*")
    .gte("workout_date", toISO(weekStart))
    .lte("workout_date", toISO(end))
    .order("workout_date")
    .order("created_at");

  if (error) {
    $("summary").replaceChildren();
    $("days").textContent = friendlyError(error);
    return;
  }
  renderSummary(data);
  renderDays(data);
}

function stat(color, big, small) {
  const el = document.createElement("div");
  el.className = "stat";
  if (color) el.style.setProperty("--c", color);
  const b = document.createElement("div"); b.className = "big"; b.textContent = big;
  const s = document.createElement("div"); s.className = "small"; s.textContent = small;
  el.append(b, s);
  return el;
}

function renderSummary(rows) {
  const box = $("summary");
  box.replaceChildren();
  const totalMin = rows.reduce((s, r) => s + (r.duration_min || 0), 0);
  const activeDays = new Set(rows.map((r) => r.workout_date)).size;
  box.appendChild(stat(null, String(rows.length), `workouts · ${activeDays}/7 active days · ${minutesText(totalMin)}`));

  for (const [key, t] of Object.entries(TYPES)) {
    const mine = rows.filter((r) => r.type === key);
    const min = mine.reduce((s, r) => s + (r.duration_min || 0), 0);
    let detail = mine.length ? minutesText(min) : "—";
    if (key === "running") {
      const unit = prefs.distanceUnit;
      const withDist = mine.filter((r) => r.distance != null);
      if (withDist.length) {
        const total = withDist.reduce((s, r) => s + distanceIn(Number(r.distance), r.distance_unit, unit), 0);
        detail = `${round(total, 2)} ${unit} · ${detail}`;
      }
    }
    box.appendChild(stat(t.color, `${t.icon} ${mine.length}`, `${t.label} · ${detail}`));
  }
}

function renderDays(rows) {
  const box = $("days");
  box.replaceChildren();
  const today = toISO(new Date());
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    const iso = toISO(day);
    const wrap = document.createElement("div");
    wrap.className = "day";
    const head = document.createElement("div");
    head.className = "day-head" + (iso === today ? " today" : "");
    head.textContent = fmt(day, { weekday: "long", month: "short", day: "numeric" }) + (iso === today ? " · Today" : "");
    wrap.appendChild(head);

    const todays = rows.filter((r) => r.workout_date === iso);
    if (!todays.length) {
      const e = document.createElement("div"); e.className = "empty"; e.textContent = "Rest day";
      wrap.appendChild(e);
    }
    for (const r of todays) wrap.appendChild(workoutRow(r));
    box.appendChild(wrap);
  }
}

function workoutRow(r) {
  const t = TYPES[r.type];
  const row = document.createElement("div");
  row.className = "workout";

  const info = document.createElement("div");
  info.className = "info";
  const parts = [];
  if (r.duration_min) parts.push(minutesText(r.duration_min));
  if (r.distance != null) parts.push(`${round(Number(r.distance), 2)} ${r.distance_unit}`);
  const line = document.createElement("div");
  line.append(typeTag(r.type), parts.length ? `  ${parts.join(" · ")}` : "");
  info.appendChild(line);
  if (r.notes) {
    const n = document.createElement("div"); n.className = "notes"; n.textContent = r.notes;
    info.appendChild(n);
  }

  const del = document.createElement("button");
  del.className = "del";
  del.title = "Delete";
  del.setAttribute("aria-label", "Delete workout");
  del.textContent = "✕";
  del.addEventListener("click", async () => {
    if (!confirm(`Delete this ${t.label.toLowerCase()} workout?`)) return;
    const { error } = await db.from("workouts").delete().eq("id", r.id);
    if (error) return alert(error.message);
    stale.progress = true;
    loadWeek();
  });

  row.append(info, del);
  return row;
}

renderTypePicker();
