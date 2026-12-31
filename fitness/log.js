// "Log" tab: add workouts and see one week at a time.
let selectedType = "running";
let weekStart = mondayOf(new Date());
let weekSteps = [];
let setsByWorkout = {};

function renderTypePicker() {
  const box = $("type-picker");
  box.replaceChildren();
  for (const [key, t] of Object.entries(TYPES)) {
    if (t.importedOnly) continue;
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
  $("exercise-box").hidden = selectedType === "running";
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
  const { data: saved, error } = await db.from("workouts").insert(row).select("id").single();
  if (error) { btn.disabled = false; return flash(msg, friendlyError(error), true); }
  const exercises = $("exercise-box").hidden ? [] : exerciseValues();
  if (exercises.length) {
    const { error: exErr } = await db.from("exercise_sets").insert(
      exercises.map((x) => ({ ...x, workout_id: saved.id, performed_on: row.workout_date })));
    if (exErr) { btn.disabled = false; return flash(msg, "Workout saved, but the exercises didn't: " + friendlyError(exErr), true); }
  }
  btn.disabled = false;
  if (exercises.length) stale.records = true;
  clearExercises();
  loadMyExercises();
  flash(msg, "Saved ✅");
  stale.progress = true;
  loadStreak();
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
  const [{ data: steps }, { data: sets }] = await Promise.all([
    db.from("daily_steps").select("day, steps").gte("day", toISO(weekStart)).lte("day", toISO(end)),
    db.from("exercise_sets").select("workout_id, exercise, set_number, sets, reps, weight, weight_unit, created_at")
      .gte("performed_on", toISO(weekStart)).lte("performed_on", toISO(end)).order("created_at"),
  ]);
  weekSteps = steps || [];
  setsByWorkout = {};
  for (const x of sets || []) (setsByWorkout[x.workout_id] ??= []).push(x);
  loadPullups();
  loadGoalWeeks();
  loadYearSteps();
  loadMiles();
  renderRings(data);
  renderSummary(data);
  renderDays(data);
}

// ---------- Goal rings ----------
const RING_ICONS = {
  workouts: '<path d="M6.5 6.5l11 11M4 9l5-5M15 20l5-5M2.5 11.5l2 2M19.5 10.5l2 2M11.5 2.5l2 2M10.5 19.5l2 2"/>',
  minutes:  '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
  running:  '<path d="M13 4.5a1.5 1.5 0 1 0 0-.01M7 21l3-6 3 2v4M10 15l1-5 3 2 3 1M8 11l3-1"/>',
  steps:    '<path d="M8 3c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5zM6 16h4v2a2 2 0 0 1-4 0zM16 7c2 0 3 2 3 5s-1 5-3 5-3-2-3-5 1-5 3-5zM14 20h4v.5a2 2 0 0 1-4 0z"/>',
};

function ringCard({ key, title, color, value, goal, big, goalText, footer }) {
  const card = document.createElement("section");
  card.className = "card ring-card";
  const head = document.createElement("div");
  head.className = "ring-head";
  const h = document.createElement("h3"); h.textContent = title;
  const ic = svgEl("svg", { viewBox: "0 0 24 24", class: "ring-icon", "aria-hidden": "true" });
  ic.style.stroke = color;
  ic.innerHTML = RING_ICONS[key];
  head.append(h, ic);

  const size = 150, r = 62, sw = 11, c = 2 * Math.PI * r;
  const pct = goal > 0 ? Math.min(1, value / goal) : 0;
  const wrap = document.createElement("div");
  wrap.className = "ring-wrap";
  const svg = svgEl("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: "img",
    "aria-label": `${title}: ${big} of ${goalText}` });
  svg.appendChild(svgEl("circle", { cx: size / 2, cy: size / 2, r, fill: "none", stroke: "#2a2d2c", "stroke-width": sw }));
  if (pct > 0) {
    svg.appendChild(svgEl("circle", { cx: size / 2, cy: size / 2, r, fill: "none", stroke: color, "stroke-width": sw,
      "stroke-linecap": "round", "stroke-dasharray": `${c * pct} ${c}`, transform: `rotate(-90 ${size / 2} ${size / 2})` }));
  }
  const center = document.createElement("div");
  center.className = "ring-center";
  const b = document.createElement("div"); b.className = "ring-big"; b.textContent = big;
  const g = document.createElement("div"); g.className = "ring-goal"; g.textContent = goalText;
  center.append(b, g);
  wrap.append(svg, center);

  const foot = document.createElement("div");
  foot.className = "ring-foot";
  const dot = document.createElement("span"); dot.className = "dot"; dot.style.background = color;
  foot.append(dot, footer);
  card.append(head, wrap, foot);
  return card;
}

function renderRings(rows) {
  const isThisWeek = toISO(weekStart) === toISO(mondayOf(new Date()));
  $("rings-title").textContent = isThisWeek ? "This week" : `Week of ${shortDate(weekStart)}`;
  const count = rows.length;
  const mins = rows.reduce((s, r) => s + (r.duration_min || 0), 0);
  const unit = goals.run_unit;
  const dist = round(rows.filter((r) => r.type === "running" && r.distance != null)
    .reduce((s, r) => s + distanceIn(Number(r.distance), r.distance_unit, unit), 0), 1);
  const left = (v, g, fmtFn) => v >= g ? "Goal reached — nice work" : `${fmtFn(g - v)} to your goal`;

  const stepTotal = weekSteps.reduce((a, r) => a + (r.steps || 0), 0);
  const stepGoal = goals.steps_per_day * 7;
  const stepsBig = stepTotal >= 100000 ? `${round(stepTotal / 1000, 0)}K` : stepTotal >= 10000 ? `${round(stepTotal / 1000, 1)}K` : stepsText(stepTotal);

  $("rings").replaceChildren(
    ringCard({ key: "steps", title: "Steps", color: ACCENT.orange, value: stepTotal, goal: stepGoal,
      big: stepsBig, goalText: `${stepGoal >= 10000 ? round(stepGoal / 1000, 1) + "K" : stepsText(stepGoal)} goal`,
      footer: weekSteps.length ? left(stepTotal, stepGoal, (n) => `${stepsText(n)} steps`) : "Connect Garmin to count steps" }),
    ringCard({ key: "workouts", title: "Workouts", color: ACCENT.teal, value: count, goal: goals.workouts_per_week,
      big: String(count), goalText: `${goals.workouts_per_week} workout goal`,
      footer: left(count, goals.workouts_per_week, (n) => `${n} more workout${n === 1 ? "" : "s"}`) }),
    ringCard({ key: "minutes", title: "Active minutes", color: ACCENT.sage, value: mins, goal: goals.minutes_per_week,
      big: String(mins), goalText: `${goals.minutes_per_week} min goal`,
      footer: left(mins, goals.minutes_per_week, (n) => `${n} min`) }),
    ringCard({ key: "running", title: "Running", color: "#9887ef", value: dist, goal: goals.run_distance,
      big: `${dist}`, goalText: `${goals.run_distance} ${unit} goal`,
      footer: left(dist, goals.run_distance, (n) => `${round(n, 1)} ${unit}`) }),
  );
}

// ---------- Goals editor ----------
$("edit-goals").addEventListener("click", () => {
  $("g-workouts").value = goals.workouts_per_week;
  $("g-minutes").value = goals.minutes_per_week;
  $("g-distance").value = goals.run_distance;
  $("g-steps").value = goals.steps_per_day;
  $("g-year-steps").value = goals.steps_per_year || "";
  $("g-unit").value = goals.run_unit;
  $("goals-msg").textContent = "";
  $("goals-dialog").showModal();
});
$("goals-cancel").addEventListener("click", () => $("goals-dialog").close());
$("goals-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const next = {
    workouts_per_week: Number($("g-workouts").value),
    minutes_per_week: Number($("g-minutes").value),
    run_distance: Number($("g-distance").value),
    run_unit: $("g-unit").value,
    steps_per_day: Number($("g-steps").value),
    steps_per_year: $("g-year-steps").value ? Number($("g-year-steps").value) : null,
  };
  flash($("goals-msg"), "Saving…");
  const error = await saveGoals(next);
  if (error) return flash($("goals-msg"), friendlyError(error), true);
  $("goals-dialog").close();
  loadWeek();
});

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

  for (const [key, t] of Object.entries(TYPES)) {
    const mine = rows.filter((r) => r.type === key);
    if (t.importedOnly && !mine.length) continue;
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
  const byEx = new Map();
  for (const x of setsByWorkout[r.id] || []) {
    const k = x.exercise.toLowerCase();
    if (!byEx.has(k)) byEx.set(k, []);
    byEx.get(k).push(x);
  }
  for (const rows of byEx.values()) {
    const e = document.createElement("div"); e.className = "ex-line";
    const nm = document.createElement("span"); nm.textContent = rows[0].exercise;
    const done = rows.filter((x) => x.reps != null || x.weight != null);
    e.append(nm, done.length ? ` ${setsSummary(done)}` : "");
    info.appendChild(e);
  }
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
    if (!confirm(`Delete this ${t.label.toLowerCase()} workout${(setsByWorkout[r.id] || []).length ? " and its exercises" : ""}?`)) return;
    const { error } = await db.from("workouts").delete().eq("id", r.id);
    if (error) return alert(error.message);
    stale.progress = stale.records = true;
    loadStreak();
    loadWeek();
  });

  row.append(info, del);
  return row;
}

renderTypePicker();

// ---------- Yearly step goal ----------
async function loadYearSteps() {
  const card = $("year-steps-card");
  const goal = Number(goals.steps_per_year) || 0;
  card.hidden = !goal;
  if (!goal) return;
  const today = new Date();
  const year = Math.max(today.getFullYear(), Number(stepsGoalYear) || 0);
  const notStarted = year > today.getFullYear();
  const now = notStarted ? new Date(year, 0, 1) : today;
  const jan1 = new Date(year, 0, 1), dec31 = new Date(year, 11, 31);
  const { data, error } = await db.from("daily_steps").select("day, steps")
    .gte("day", toISO(jan1)).lte("day", toISO(dec31)).limit(400);
  if (error) { $("ys-sub").textContent = friendlyError(error); return; }
  const total = (data || []).reduce((s, r) => s + (Number(r.steps) || 0), 0);
  const daysInYear = Math.round((dec31 - jan1) / 864e5) + 1;
  const dayOfYear = Math.round((new Date(year, now.getMonth(), now.getDate()) - jan1) / 864e5) + 1;
  const daysLeft = daysInYear - dayOfYear; // not counting today
  if (notStarted) {
    $("ys-title").textContent = `${year} step goal`;
    $("ys-total").textContent = "0";
    $("ys-goal").textContent = `of ${stepsText(goal)} steps`;
    $("ys-bar").style.width = "0%"; $("ys-pace").style.left = "0%";
    $("ys-pct").textContent = "0%";
    $("ys-left").textContent = stepsText(goal);
    $("ys-need").textContent = stepsText(Math.ceil(goal / daysInYear));
    $("ys-sub").textContent = `Starts January 1, ${year}`;
    $("ys-sub").classList.remove("behind");
    return;
  }
  const pct = Math.min(100, (total / goal) * 100);
  const pacePct = (dayOfYear / daysInYear) * 100;
  const onPace = Math.round(goal * dayOfYear / daysInYear);
  const diff = total - onPace;

  $("ys-title").textContent = `${year} step goal`;
  $("ys-total").textContent = stepsText(total);
  $("ys-goal").textContent = `of ${stepsText(goal)} steps`;
  $("ys-bar").style.width = pct + "%";
  $("ys-pace").style.left = pacePct + "%";
  $("ys-pct").textContent = `${round(pct, 1)}%`;
  $("ys-left").textContent = total >= goal ? "Goal reached 🎉" : stepsText(goal - total);
  $("ys-need").textContent = total >= goal ? "—" : stepsText(Math.ceil((goal - total) / Math.max(1, daysLeft + 1)));
  $("ys-sub").textContent = total >= goal
    ? `You hit ${stepsText(goal)} steps this year!`
    : diff >= 0 ? `${stepsText(diff)} steps ahead of pace` : `${stepsText(-diff)} steps behind pace`;
  $("ys-sub").classList.toggle("behind", diff < 0 && total < goal);
}

// ---------- Miles run counter ----------
async function loadMiles() {
  const unit = prefs.distanceUnit;
  const { data, error } = await db.from("workouts").select("workout_date, distance, distance_unit")
    .eq("type", "running").limit(10000);
  if (error) { $("mi-sub").textContent = friendlyError(error); return; }
  const now = new Date();
  const yearStart = `${now.getFullYear()}-01-01`;
  const monthStart = toISO(new Date(now.getFullYear(), now.getMonth(), 1));
  let total = 0, year = 0, month = 0, longest = 0;
  const withDistance = (data || []).filter((r) => r.distance != null && Number(r.distance) > 0);
  for (const r of withDistance) {
    const d = distanceIn(Number(r.distance) || 0, r.distance_unit || "mi", unit);
    total += d;
    if (r.workout_date >= yearStart) year += d;
    if (r.workout_date >= monthStart) month += d;
    longest = Math.max(longest, d);
  }
  const n = (v) => round(v, 1).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const runs = withDistance.length;
  $("mi-label").textContent = unit === "km" ? "Kilometers run" : "Miles run";
  $("mi-total").textContent = n(total);
  $("mi-sub").textContent = `all time · ${runs.toLocaleString()} run${runs === 1 ? "" : "s"}`;
  $("mi-year-label").textContent = `In ${now.getFullYear()}`;
  $("mi-year").textContent = n(year);
  $("mi-month").textContent = n(month);
  $("mi-long").textContent = longest ? n(longest) : "—";
}
