// Exercises inside a workout (preset list + your own), "last time" hints, and the pull-up tally.
const PRESET_EXERCISES = {
  "Bodyweight": ["Pull-up", "Chin-up", "Push-up", "Dip", "Muscle-up", "Toes-to-bar", "Burpee", "Air squat", "Pistol squat", "Handstand push-up", "Plank", "Sit-up"],
  "Legs": ["Back squat", "Front squat", "Deadlift", "Romanian deadlift", "Lunge", "Bulgarian split squat", "Hip thrust", "Leg press", "Leg curl", "Leg extension", "Calf raise"],
  "Push": ["Bench press", "Incline bench press", "Dumbbell bench press", "Overhead press", "Push press", "Dumbbell shoulder press", "Lateral raise", "Tricep extension"],
  "Pull": ["Barbell row", "Dumbbell row", "Lat pulldown", "Seated cable row", "Face pull", "Bicep curl", "Hammer curl"],
  "Olympic & CrossFit": ["Clean", "Power clean", "Hang clean", "Snatch", "Power snatch", "Clean & jerk", "Thruster", "Kettlebell swing", "Wall ball", "Box jump", "Double-under", "Rowing (cal)", "Assault bike (cal)"],
};
const PRESET_SET = new Set(Object.values(PRESET_EXERCISES).flat().map((n) => n.toLowerCase()));
let myExercises = []; // names you've typed yourself before

async function loadMyExercises() {
  const { data } = await db.from("exercise_sets").select("exercise").order("created_at", { ascending: false }).limit(1000);
  const seen = new Set();
  myExercises = [];
  for (const r of data || []) {
    const k = r.exercise.toLowerCase();
    if (!PRESET_SET.has(k) && !seen.has(k)) { seen.add(k); myExercises.push(r.exercise); }
  }
}

function setsText(r) {
  const parts = [`${r.sets} × ${r.reps ?? "?"}`];
  parts.push(r.weight != null ? `@ ${round(Number(r.weight), 1)} ${r.weight_unit || ""}`.trim() : "bodyweight");
  return parts.join(" ");
}

// ---------- One exercise row in the log form ----------
function exerciseRow() {
  const row = document.createElement("div");
  row.className = "ex-row";

  const pick = document.createElement("select");
  pick.className = "ex-pick";
  pick.setAttribute("aria-label", "Exercise");
  const ph = new Option("Choose an exercise…", ""); ph.disabled = true; ph.selected = true;
  pick.appendChild(ph);
  if (myExercises.length) {
    const g = document.createElement("optgroup"); g.label = "Your exercises";
    myExercises.forEach((n) => g.appendChild(new Option(n, n)));
    pick.appendChild(g);
  }
  for (const [group, names] of Object.entries(PRESET_EXERCISES)) {
    const g = document.createElement("optgroup"); g.label = group;
    names.forEach((n) => g.appendChild(new Option(n, n)));
    pick.appendChild(g);
  }
  pick.appendChild(new Option("Other (type your own)…", "__custom"));

  const custom = document.createElement("input");
  custom.className = "ex-custom"; custom.placeholder = "Exercise name"; custom.maxLength = 80; custom.hidden = true;

  const num = (cls, label, ph2, attrs) => {
    const l = document.createElement("label"); l.className = cls; l.textContent = label;
    const i = document.createElement("input"); i.type = "number"; i.placeholder = ph2;
    Object.assign(i, attrs); l.appendChild(i); return [l, i];
  };
  const [setsL, setsI] = num("ex-n", "Sets", "3", { min: 1, max: 100, step: 1, inputMode: "numeric" });
  const [repsL, repsI] = num("ex-n", "Reps", "10", { min: 1, max: 1000, step: 1, inputMode: "numeric" });
  const [wL, wI] = num("ex-w", "Weight", "opt.", { min: 0, max: 1999, step: 0.5, inputMode: "decimal" });
  const unit = document.createElement("select");
  unit.className = "ex-unit";
  unit.append(new Option("lb", "lb"), new Option("kg", "kg"));
  unit.value = prefs.weightUnit;
  unit.addEventListener("change", () => (prefs.weightUnit = unit.value));
  const wWrap = document.createElement("span"); wWrap.className = "inline"; wL.appendChild(wWrap);
  wWrap.append(wI, unit);

  const del = document.createElement("button");
  del.type = "button"; del.className = "del"; del.textContent = "✕"; del.setAttribute("aria-label", "Remove exercise");
  del.addEventListener("click", () => row.remove());

  const hint = document.createElement("div");
  hint.className = "ex-hint";

  const nums = document.createElement("div");
  nums.className = "ex-nums";
  nums.append(setsL, repsL, wL);

  const top = document.createElement("div");
  top.className = "ex-top";
  top.append(pick, del);

  row.append(top, custom, nums, hint);

  const name = () => (pick.value === "__custom" ? custom.value.trim() : pick.value);
  let lookup = 0;
  const showHistory = async () => {
    const n = name();
    hint.replaceChildren();
    if (!n) return;
    const my = ++lookup;
    const { data } = await db.from("exercise_sets").select("performed_on, sets, reps, weight, weight_unit")
      .ilike("exercise", n.replace(/[%_]/g, "\\$&")).order("performed_on", { ascending: false }).order("created_at", { ascending: false }).limit(10);
    if (my !== lookup) return; // a newer choice replaced this one
    if (!data || !data.length) { hint.textContent = "First time logging this one 💪"; return; }
    const lastDay = data[0].performed_on;
    const last = data.filter((r) => r.performed_on === lastDay);
    const label = document.createElement("span");
    label.textContent = `Last time · ${fmt(parseISO(lastDay), { month: "short", day: "numeric" })}: ${last.map(setsText).join(", ")}`;
    const use = document.createElement("button");
    use.type = "button"; use.className = "link-btn"; use.textContent = "Use these";
    use.addEventListener("click", () => {
      setsI.value = last[0].sets ?? ""; repsI.value = last[0].reps ?? "";
      wI.value = last[0].weight ?? ""; if (last[0].weight_unit) unit.value = last[0].weight_unit;
    });
    hint.append(label, use);
  };
  pick.addEventListener("change", () => {
    custom.hidden = pick.value !== "__custom";
    if (!custom.hidden) custom.focus();
    showHistory();
  });
  custom.addEventListener("change", showHistory);

  row._value = () => {
    const n = name();
    if (!n) return null;
    return {
      exercise: n,
      sets: Number(setsI.value) || 1,
      reps: repsI.value ? Number(repsI.value) : null,
      weight: wI.value !== "" ? Number(wI.value) : null,
      weight_unit: wI.value !== "" ? unit.value : null,
    };
  };
  row._set = (name0, sets0) => { pick.value = name0; if (sets0) setsI.value = sets0; showHistory(); };
  return row;
}

function addExerciseRow() {
  const row = exerciseRow();
  $("exercise-list").appendChild(row);
  return row;
}
function exerciseValues() {
  return [...$("exercise-list").children].map((r) => r._value()).filter(Boolean);
}
function clearExercises() { $("exercise-list").replaceChildren(); }

$("add-exercise").addEventListener("click", () => addExerciseRow().querySelector(".ex-pick").focus());

// ---------- Pull-up tally ----------
async function loadPullups() {
  const end = addDays(weekStart, 6);
  const [{ data: total }, { data: rows }] = await Promise.all([
    db.rpc("total_pullups"),
    db.from("exercise_sets").select("performed_on, sets, reps").ilike("exercise", "pull-up"),
  ]);
  const count = (r) => (r.sets || 0) * (r.reps || 0);
  const byDay = {};
  (rows || []).forEach((r) => (byDay[r.performed_on] = (byDay[r.performed_on] || 0) + count(r)));
  const week = (rows || []).filter((r) => r.performed_on >= toISO(weekStart) && r.performed_on <= toISO(end)).reduce((s, r) => s + count(r), 0);
  const best = Math.max(0, ...Object.values(byDay));
  $("pu-total").textContent = stepsText(Number(total) || 0);
  $("pu-week").textContent = stepsText(week);
  $("pu-best").textContent = best ? stepsText(best) : "—";
}

// Quick log: jumps to the form with a weight-lifting workout and a Pull-up row ready.
$("pu-quick").addEventListener("click", () => {
  if (selectedType === "running") { selectedType = "weightlifting"; renderTypePicker(); }
  addExerciseRow()._set("Pull-up");
  $("workout-form").scrollIntoView({ behavior: "smooth", block: "start" });
});
