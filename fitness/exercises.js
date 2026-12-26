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

const SET_BOXES = 6;

// Premade workouts you can pick in one tap.
const PREMADE_WORKOUTS = {
  push: { label: "Push day", exercises: ["Bench press", "Overhead press", "Incline bench press", "Dip", "Lateral raise", "Tricep extension"] },
  pull: { label: "Pull day", exercises: ["Pull-up", "Barbell row", "Lat pulldown", "Seated cable row", "Face pull", "Bicep curl"] },
  legs: { label: "Leg day",  exercises: ["Back squat", "Romanian deadlift", "Bulgarian split squat", "Leg press", "Leg curl", "Calf raise"] },
};

function setsText(r) {
  const parts = [`${r.sets} × ${r.reps ?? "?"}`];
  parts.push(r.weight != null ? `@ ${round(Number(r.weight), 1)} ${r.weight_unit || ""}`.trim() : "bodyweight");
  return parts.join(" ");
}

// Text for one exercise's sets on one day, e.g. "2 × 8 @ 135 lb, 1 × 6 @ 145 lb".
// Rows are either one-row-per-set (sets = 1) or older rows with a set count; identical
// neighbouring sets are merged.
function sortSets(rows) {
  return [...rows].sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
}
function setsSummary(rows) {
  const groups = [];
  for (const r of sortSets(rows)) {
    const g = groups[groups.length - 1];
    if (g && g.reps === r.reps && Number(g.weight) === Number(r.weight) && (g.weight == null) === (r.weight == null) && g.weight_unit === r.weight_unit)
      g.sets += r.sets || 1;
    else groups.push({ ...r, sets: r.sets || 1 });
  }
  return groups.map(setsText).join(", ");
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

  const unit = document.createElement("select");
  unit.className = "ex-unit"; unit.setAttribute("aria-label", "Weight unit");
  unit.append(new Option("lb", "lb"), new Option("kg", "kg"));
  unit.value = prefs.weightUnit;
  unit.addEventListener("change", () => (prefs.weightUnit = unit.value));

  const del = document.createElement("button");
  del.type = "button"; del.className = "del"; del.textContent = "✕"; del.setAttribute("aria-label", "Remove exercise");
  del.addEventListener("click", () => row.remove());

  const hint = document.createElement("div");
  hint.className = "ex-hint";

  // Six set boxes, each with its own reps and weight.
  const grid = document.createElement("div");
  grid.className = "set-grid";
  const boxes = [];
  const unitSuffixes = [];
  unit.addEventListener("change", () => unitSuffixes.forEach((t) => (t.textContent = unit.value)));
  for (let i = 1; i <= SET_BOXES; i++) {
    const box = document.createElement("div"); box.className = "set-box";
    const h = document.createElement("div"); h.className = "set-n"; h.textContent = `Set ${i}`;
    const reps = document.createElement("input");
    Object.assign(reps, { type: "number", min: 1, max: 1000, step: 1, inputMode: "numeric", placeholder: "–" });
    reps.setAttribute("aria-label", `Set ${i} reps`);
    const wt = document.createElement("input");
    Object.assign(wt, { type: "number", min: 0, max: 1999, step: 0.5, inputMode: "decimal", placeholder: "–" });
    wt.setAttribute("aria-label", `Set ${i} weight`);
    const mark = () => box.classList.toggle("filled", reps.value !== "" || wt.value !== "");
    reps.addEventListener("input", mark); wt.addEventListener("input", mark);
    const field = (input, text) => {
      const f = document.createElement("span"); f.className = "set-field";
      const t = document.createElement("span"); t.className = "set-suffix"; t.textContent = text;
      f.append(input, t); return [f, t];
    };
    const [rf] = field(reps, "reps");
    const [wf, wSuffix] = field(wt, unit.value);
    unitSuffixes.push(wSuffix);
    box.append(h, rf, wf);
    grid.appendChild(box);
    boxes.push({ box, reps, wt, mark });
  }

  const tools = document.createElement("div"); tools.className = "set-tools";
  const unitL = document.createElement("label"); unitL.className = "set-unit"; unitL.textContent = "Weight in";
  unitL.appendChild(unit);
  const copy = document.createElement("button");
  copy.type = "button"; copy.className = "link-btn"; copy.textContent = "Copy set 1 to all";
  copy.addEventListener("click", () => {
    const [first, ...rest] = boxes;
    rest.forEach((b) => { b.reps.value = first.reps.value; b.wt.value = first.wt.value; b.mark(); });
  });
  const clear = document.createElement("button");
  clear.type = "button"; clear.className = "link-btn"; clear.textContent = "Clear";
  clear.addEventListener("click", () => boxes.forEach((b) => { b.reps.value = ""; b.wt.value = ""; b.mark(); }));
  tools.append(unitL, copy, clear);

  const top = document.createElement("div");
  top.className = "ex-top";
  top.append(pick, del);

  row.append(top, custom, hint, grid, tools);

  const fill = (sets) => {
    boxes.forEach((b, i) => {
      const x = sets[i];
      b.reps.value = x?.reps ?? ""; b.wt.value = x?.weight ?? ""; b.mark();
    });
    const u = sets.find((x) => x.weight_unit)?.weight_unit;
    if (u) { unit.value = u; unit.dispatchEvent(new Event("change")); }
  };

  const name = () => (pick.value === "__custom" ? custom.value.trim() : pick.value);
  let lookup = 0;
  const showHistory = async () => {
    const n = name();
    hint.replaceChildren();
    if (!n) return;
    const my = ++lookup;
    const { data } = await db.from("exercise_sets").select("performed_on, set_number, sets, reps, weight, weight_unit, created_at")
      .ilike("exercise", n.replace(/[%_]/g, "\\$&")).order("performed_on", { ascending: false }).order("created_at", { ascending: false }).limit(30);
    if (my !== lookup) return; // a newer choice replaced this one
    if (!data || !data.length) { hint.textContent = "First time logging this one 💪"; return; }
    const lastDay = data[0].performed_on;
    const last = sortSets(data.filter((r) => r.performed_on === lastDay));
    const label = document.createElement("span");
    label.textContent = `Last time · ${fmt(parseISO(lastDay), { month: "short", day: "numeric" })}: ${setsSummary(last)}`;
    const use = document.createElement("button");
    use.type = "button"; use.className = "link-btn"; use.textContent = "Use these";
    // Expand older "5 × 5" rows into one box per set.
    use.addEventListener("click", () => fill(last.flatMap((r) => Array(Math.min(r.sets || 1, SET_BOXES)).fill(r)).slice(0, SET_BOXES)));
    hint.append(label, use);
  };
  pick.addEventListener("change", () => {
    custom.hidden = pick.value !== "__custom";
    if (!custom.hidden) custom.focus();
    showHistory();
  });
  custom.addEventListener("change", showHistory);

  // One saved row per filled set box.
  row._value = () => {
    const n = name();
    if (!n) return [];
    const out = [];
    boxes.forEach((b, i) => {
      if (b.reps.value === "" && b.wt.value === "") return;
      out.push({
        exercise: n, set_number: i + 1, sets: 1,
        reps: b.reps.value ? Number(b.reps.value) : null,
        weight: b.wt.value !== "" ? Number(b.wt.value) : null,
        weight_unit: b.wt.value !== "" ? unit.value : null,
      });
    });
    return out; // an exercise with no sets filled in (e.g. skipped from a preset) isn't saved
  };
  row._set = (name0) => { pick.value = name0; showHistory(); };
  row._name = name;
  return row;
}

function addExerciseRow() {
  const row = exerciseRow();
  $("exercise-list").appendChild(row);
  return row;
}
function exerciseValues() {
  return [...$("exercise-list").children].flatMap((r) => r._value());
}
function clearExercises() {
  $("exercise-list").replaceChildren();
  document.querySelectorAll("[data-premade]").forEach((x) => x.classList.remove("on"));
}

$("add-exercise").addEventListener("click", () => addExerciseRow().querySelector(".ex-pick").focus());

// Premade Push / Pull / Leg day: switches to weight lifting and adds that day's exercises.
document.querySelectorAll("[data-premade]").forEach((b) => b.addEventListener("click", () => {
  const plan = PREMADE_WORKOUTS[b.dataset.premade];
  if (selectedType !== "weightlifting") { selectedType = "weightlifting"; renderTypePicker(); }
  const filled = [...$("exercise-list").children].filter((r) => r._name());
  if (filled.length && !confirm(`Replace the exercises already in this workout with ${plan.label}?`)) return;
  clearExercises();
  plan.exercises.forEach((n) => addExerciseRow()._set(n));
  document.querySelectorAll("[data-premade]").forEach((x) => x.classList.toggle("on", x === b));
  const notes = $("w-notes");
  if (!notes.value || Object.values(PREMADE_WORKOUTS).some((w) => w.label === notes.value)) notes.value = plan.label;
}));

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
