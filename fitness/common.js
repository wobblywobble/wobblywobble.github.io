// Shared setup and helpers used by every tab.
const db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);

// Colors are a colorblind-checked set for the dark theme; the order matches how they stack in charts.
const TYPES = {
  running:       { label: "Running",        icon: "🏃", color: "#f26a2e" },
  pilates:       { label: "Pilates",        icon: "🧘", color: "#1fae9b" },
  weightlifting: { label: "Weight lifting", icon: "🏋️", color: "#9887ef" },
  crossfit:      { label: "CrossFit",       icon: "🔥", color: "#d28e05" },
  other:         { label: "Other",          icon: "✨", color: "#7d817e", importedOnly: true }, // walks, rides… from Garmin
};
// Interface accents (from the design): rings, highlights.
const ACCENT = { orange: "#ff7844", teal: "#4fcfbb", sage: "#bbc891" };

// ---------- Dates (local time, Monday-start weeks) ----------
function pad(n) { return String(n).padStart(2, "0"); }
function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); }
function fmt(d, opts) { return d.toLocaleDateString(undefined, opts); }
function shortDate(d) { return fmt(d, { month: "short", day: "numeric" }); }

// ---------- Numbers & units ----------
function minutesText(m) { return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`; }
function round(n, places = 1) { const f = 10 ** places; return Math.round(n * f) / f; }
const KM_PER_MI = 1.609344;
const LB_PER_KG = 2.20462262;
function distanceIn(value, fromUnit, toUnit) {
  if (fromUnit === toUnit) return value;
  return toUnit === "km" ? value * KM_PER_MI : value / KM_PER_MI;
}
function weightIn(value, fromUnit, toUnit) {
  if (fromUnit === toUnit) return value;
  return toUnit === "kg" ? value / LB_PER_KG : value * LB_PER_KG;
}
const prefs = {
  get distanceUnit() { return localStorage.getItem("distanceUnit") || "mi"; },
  set distanceUnit(v) { localStorage.setItem("distanceUnit", v); },
  get weightUnit() { return localStorage.getItem("weightUnit") || "lb"; },
  set weightUnit(v) { localStorage.setItem("weightUnit", v); },
};

// ---------- Messages ----------
function friendlyError(error) {
  if (/does not exist|Could not find the table/i.test(error.message)) {
    return "This part of the database isn't set up yet.";
  }
  return error.message;
}
function flash(el, text, isError) {
  el.classList.toggle("error", !!isError);
  el.textContent = text;
  if (!isError) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 2500);
}

// A small "type" tag: colored dot + name in normal text color.
function typeTag(key) {
  const t = TYPES[key];
  const tag = document.createElement("span");
  tag.className = "tag";
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = t.color;
  tag.append(dot, `${t.icon} ${t.label}`);
  return tag;
}

// Other tabs set this when workouts change, so Progress reloads next time it's opened.
const stale = { progress: true, weight: true, recovery: true, connect: true, records: true };

// ---------- Weekly goals (stored in Supabase, one row per person) ----------
let goals = { workouts_per_week: 4, minutes_per_week: 150, run_distance: 10, run_unit: "mi", steps_per_day: 10000, steps_per_year: 5000000 };
async function loadGoals() {
  const { data } = await db.from("user_goals").select("workouts_per_week, minutes_per_week, run_distance, run_unit, steps_per_day, steps_per_year, steps_goal_year, goal_prompt_week").maybeSingle();
  if (data) { goalPromptWeek = data.goal_prompt_week; delete data.goal_prompt_week; stepsGoalYear = data.steps_goal_year; delete data.steps_goal_year; goals = { ...data, run_distance: Number(data.run_distance) }; }
}
let stepsGoalYear = null; // first year the yearly step goal counts
let goalPromptWeek = null; // last 4-week milestone you were asked about
async function saveGoals(next) {
  const { error } = await db.from("user_goals").upsert({ ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return error;
  goals = next;
  // New goals apply from this week on; earlier weeks keep the goals they had.
  await db.from("goal_history").insert({ ...next, effective_from: toISO(mondayOf(new Date())) });
  return null;
}

// ---------- Week streak (weeks in a row with at least one workout) ----------
async function loadStreak() {
  const thisWeek = mondayOf(new Date());
  const { data, error } = await db.from("workouts").select("workout_date")
    .gte("workout_date", toISO(addDays(thisWeek, -7 * 104)));
  if (error) return 0;
  const active = new Set(data.map((r) => toISO(mondayOf(parseISO(r.workout_date)))));
  let n = 0;
  let w = active.has(toISO(thisWeek)) ? thisWeek : addDays(thisWeek, -7); // this week isn't over yet
  while (active.has(toISO(w))) { n++; w = addDays(w, -7); }
  const pill = $("streak-pill");
  pill.hidden = n < 1;
  pill.textContent = `⚡ ${n}-week streak`;
  return n;
}

// ---------- Device sync program (Supabase Edge Function) ----------
async function callSync(body) {
  const { data, error } = await db.functions.invoke("fitness-sync", { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j.error) msg = j.error; } catch (_) { /* keep generic */ }
    throw new Error(msg);
  }
  return data;
}
function stepsText(n) { return Math.round(n).toLocaleString(); }
