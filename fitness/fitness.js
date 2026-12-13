// ---------- Setup ----------
const db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);

const TYPES = {
  running:       { label: "Running",       icon: "🏃", color: "var(--running)" },
  pilates:       { label: "Pilates",       icon: "🧘", color: "var(--pilates)" },
  weightlifting: { label: "Weight lifting", icon: "🏋️", color: "var(--weightlifting)" },
  crossfit:      { label: "CrossFit",      icon: "🔥", color: "var(--crossfit)" },
};

let selectedType = "running";
let weekStart = mondayOf(new Date());

// ---------- Date helpers (local time, Monday-start weeks) ----------
function pad(n) { return String(n).padStart(2, "0"); }
function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); }
function fmt(d, opts) { return d.toLocaleDateString(undefined, opts); }

// ---------- Auth ----------
async function showAuthMessage(text, isError) {
  $("auth-msg").textContent = text;
  $("auth-msg").classList.toggle("error", !!isError);
}

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthMessage("Signing in…");
  const { error } = await db.auth.signInWithPassword({ email: $("email").value, password: $("password").value });
  if (error) showAuthMessage(error.message, true);
});

$("signup").addEventListener("click", async () => {
  if (!$("auth-form").reportValidity()) return;
  showAuthMessage("Creating account…");
  const { data, error } = await db.auth.signUp({
    email: $("email").value,
    password: $("password").value,
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  if (error) return showAuthMessage(error.message, true);
  if (!data.session) showAuthMessage("Check your email for a confirmation link, then come back and sign in.");
});

$("signout").addEventListener("click", () => db.auth.signOut());

db.auth.onAuthStateChange((_event, session) => {
  $("loading").hidden = true;
  const signedIn = !!session;
  $("auth").hidden = signedIn;
  $("app").hidden = !signedIn;
  $("signout").hidden = !signedIn;
  if (signedIn) loadWeek();
});

// ---------- Log form ----------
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

$("w-unit").value = localStorage.getItem("distanceUnit") || "mi";
$("w-unit").addEventListener("change", () => localStorage.setItem("distanceUnit", $("w-unit").value));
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
  msg.classList.remove("error");
  msg.textContent = "Saving…";
  const { error } = await db.from("workouts").insert(row);
  btn.disabled = false;
  if (error) { msg.classList.add("error"); msg.textContent = friendlyError(error); return; }
  msg.textContent = "Saved ✅";
  setTimeout(() => (msg.textContent = ""), 2500);
  $("w-duration").value = ""; $("w-distance").value = ""; $("w-notes").value = "";
  weekStart = mondayOf(parseISO(row.workout_date)); // jump to the week you just logged
  loadWeek();
});

function friendlyError(error) {
  if (/relation .*workouts.* does not exist|Could not find the table/i.test(error.message)) {
    return "The workouts table isn't set up in Supabase yet.";
  }
  return error.message;
}

// ---------- Week view ----------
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

function minutesText(m) { return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`; }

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
      const byUnit = {};
      mine.forEach((r) => { if (r.distance != null) byUnit[r.distance_unit] = (byUnit[r.distance_unit] || 0) + Number(r.distance); });
      const dist = Object.entries(byUnit).map(([u, v]) => `${+v.toFixed(2)} ${u}`).join(" + ");
      if (dist) detail = `${dist} · ${detail}`;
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

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.style.setProperty("--c", t.color);
  badge.textContent = `${t.icon} ${t.label}`;

  const info = document.createElement("div");
  info.className = "info";
  const parts = [];
  if (r.duration_min) parts.push(minutesText(r.duration_min));
  if (r.distance != null) parts.push(`${+Number(r.distance).toFixed(2)} ${r.distance_unit}`);
  info.textContent = parts.join(" · ") || " ";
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
    if (error) alert(error.message); else loadWeek();
  });

  row.append(badge, info, del);
  return row;
}

renderTypePicker();
