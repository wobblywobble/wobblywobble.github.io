// Shared setup and helpers used by every tab.
const db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);

// Colors are a colorblind-checked set; the order matches how they stack in charts.
const TYPES = {
  running:       { label: "Running",        icon: "🏃", color: "#257de0" },
  pilates:       { label: "Pilates",        icon: "🧘", color: "#f47230" },
  weightlifting: { label: "Weight lifting", icon: "🏋️", color: "#00b894" },
  crossfit:      { label: "CrossFit",       icon: "🔥", color: "#f2a600" },
};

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
const stale = { progress: true, weight: true };
