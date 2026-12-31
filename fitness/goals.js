// "Goals" tab: yearly goals (steps, miles run, things you count yourself like books) and progress.
let goalsYear = null;           // year being shown
let goalsList = [];             // goals for that year, with progress
const GOAL_KINDS = {
  steps:        { label: "Steps", source: "Counted from your Garmin steps" },
  run_distance: { label: "Running distance", source: "Counted from your runs" },
  count:        { label: "Something I count myself", source: "Logged by you" },
};

function yearSpan(year) {
  const jan1 = new Date(year, 0, 1), dec31 = new Date(year, 11, 31);
  const days = Math.round((dec31 - jan1) / 864e5) + 1;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let elapsed; // days of the year that have started, including today
  if (year > now.getFullYear()) elapsed = 0;
  else if (year < now.getFullYear()) elapsed = days;
  else elapsed = Math.round((today - jan1) / 864e5) + 1;
  return { from: toISO(jan1), to: toISO(dec31), days, elapsed, over: year < now.getFullYear() };
}

// Progress for each goal of one year.
async function goalsWithProgress(year) {
  const span = yearSpan(year);
  const { data: list, error } = await db.from("yearly_goals").select("*").eq("year", year).order("sort").order("created_at");
  if (error) throw error;
  const kinds = new Set((list || []).map((g) => g.kind));
  const ids = (list || []).filter((g) => g.kind === "count").map((g) => g.id);
  const [steps, runs, entries] = await Promise.all([
    kinds.has("steps") ? db.from("daily_steps").select("day, steps").gte("day", span.from).lte("day", span.to).limit(400) : { data: [] },
    kinds.has("run_distance") ? db.from("workouts").select("workout_date, distance, distance_unit").eq("type", "running").gte("workout_date", span.from).lte("workout_date", span.to).limit(5000) : { data: [] },
    ids.length ? db.from("goal_entries").select("*").in("goal_id", ids).order("entry_date", { ascending: false }).order("created_at", { ascending: false }) : { data: [] },
  ]);
  return (list || []).map((g) => {
    let done = 0, items = [];
    if (g.kind === "steps") done = (steps.data || []).reduce((s, r) => s + (Number(r.steps) || 0), 0);
    if (g.kind === "run_distance") done = (runs.data || []).filter((r) => Number(r.distance) > 0)
      .reduce((s, r) => s + distanceIn(Number(r.distance), r.distance_unit || "mi", g.unit === "km" ? "km" : "mi"), 0);
    if (g.kind === "count") { items = (entries.data || []).filter((e) => e.goal_id === g.id); done = items.reduce((s, e) => s + Number(e.amount), 0); }
    return { ...g, target: Number(g.target), done, items, span };
  });
}

// Which year to open on: this year if it has goals, otherwise the next year that does.
async function pickGoalsYear() {
  const now = new Date().getFullYear();
  const { data } = await db.from("yearly_goals").select("year").gte("year", now).order("year").limit(50);
  const years = [...new Set((data || []).map((r) => r.year))];
  return years.includes(now) ? now : years[0] || now;
}

function goalNum(g, v) {
  if (g.kind === "run_distance") return round(v, 1).toLocaleString(undefined, { maximumFractionDigits: 1 });
  return Math.round(v).toLocaleString();
}
function singular(unit) { return unit.endsWith("s") && unit.length > 2 ? unit.slice(0, -1) : unit; }

async function loadGoalsTab() {
  stale.goals = false;
  const list = $("goals-list");
  list.textContent = "Loading…";
  try {
    if (goalsYear == null) goalsYear = await pickGoalsYear();
    $("goals-year").textContent = goalsYear;
    goalsList = await goalsWithProgress(goalsYear);
  } catch (e) { list.textContent = friendlyError(e); return; }
  renderGoals();
}

function renderGoals() {
  const list = $("goals-list");
  list.replaceChildren();
  if (!goalsList.length) {
    const p = document.createElement("p"); p.className = "empty-chart";
    p.textContent = `No goals for ${goalsYear} yet. Tap “+ New goal” to add one.`;
    list.appendChild(p); return;
  }
  const onPace = goalsList.filter((g) => g.done >= g.target || g.done >= g.target * g.span.elapsed / g.span.days).length;
  const started = goalsList[0].span.elapsed > 0;
  $("goals-summary").textContent = !started ? `${goalsList.length} goals · they start January 1, ${goalsYear}`
    : `${onPace} of ${goalsList.length} goals on pace`;

  for (const g of goalsList) {
    const { days, elapsed } = g.span;
    const pct = Math.min(100, (g.done / g.target) * 100);
    const pacePct = (elapsed / days) * 100;
    const expected = g.target * elapsed / days;
    const reached = g.done >= g.target;
    const unitText = g.kind === "steps" ? "steps" : g.unit;

    const card = document.createElement("section");
    card.className = "card goal-card";

    const head = document.createElement("div"); head.className = "goal-head";
    const left = document.createElement("div");
    const h = document.createElement("h2"); h.textContent = g.title;
    const src = document.createElement("div"); src.className = "tile-sub"; src.textContent = GOAL_KINDS[g.kind].source;
    left.append(h, src);
    const menu = document.createElement("div"); menu.className = "goal-menu";
    const edit = document.createElement("button"); edit.type = "button"; edit.className = "link-btn"; edit.textContent = "Edit";
    edit.addEventListener("click", () => openGoalDialog(g));
    menu.append(edit);
    head.append(left, menu);

    const nums = document.createElement("div"); nums.className = "goal-nums";
    const big = document.createElement("div"); big.className = "goal-big"; big.textContent = goalNum(g, g.done);
    const of = document.createElement("div"); of.className = "goal-of"; of.textContent = `of ${goalNum(g, g.target)} ${unitText}`;
    const pctEl = document.createElement("div"); pctEl.className = "goal-pct"; pctEl.textContent = reached ? "Done 🎉" : `${round(pct, pct < 10 ? 1 : 0)}%`;
    const numsL = document.createElement("div"); numsL.append(big, of);
    nums.append(numsL, pctEl);

    const track = document.createElement("div"); track.className = "ys-track";
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", `${round(pct, 1)}% of goal; on-pace mark at ${round(pacePct, 0)}%`);
    const bar = document.createElement("div"); bar.className = "ys-bar"; bar.style.width = pct + "%";
    track.appendChild(bar);
    if (elapsed > 0 && !g.span.over) { const pace = document.createElement("div"); pace.className = "ys-pace"; pace.style.left = pacePct + "%"; track.appendChild(pace); }

    const status = document.createElement("div"); status.className = "goal-status";
    const left2 = g.target - g.done;
    if (reached) status.textContent = `Goal reached! ${goalNum(g, g.done - g.target)} ${unitText} extra.`;
    else if (elapsed === 0) {
      const perWeek = g.target / (days / 7);
      status.textContent = `Starts January 1 · about ${g.kind === "steps" ? goalNum(g, g.target / days) + " steps a day" : goalNum(g, perWeek) + " " + unitText + " a week"}`;
    } else if (g.span.over) status.textContent = `Year over · ${goalNum(g, left2)} ${unitText} short`;
    else {
      const diff = g.done - expected;
      const remainingDays = days - elapsed + 1;
      const need = remainingDays < 7 ? `${goalNum(g, left2)} more ${unitText} in the last ${remainingDays === 1 ? "day" : remainingDays + " days"}` : g.kind === "steps" ? `${goalNum(g, left2 / remainingDays)} steps a day` : `${goalNum(g, left2 / (remainingDays / 7))} ${unitText} a week`;
      const ahead = Math.abs(diff) < (g.kind === "steps" ? 1 : 0.05) ? "Right on pace" : `${goalNum(g, Math.abs(diff))} ${unitText} ${diff >= 0 ? "ahead of" : "behind"} pace`;
      status.textContent = `${ahead} · need ${need} to finish`;
    }

    card.append(head, nums, track, status);

    if (g.kind === "count") card.appendChild(countSection(g));
    list.appendChild(card);
  }
}

// "Add a book" form and the list of what you've logged.
function countSection(g) {
  const wrap = document.createElement("div"); wrap.className = "goal-count";
  const one = singular(g.unit) || "entry";
  const form = document.createElement("form"); form.className = "goal-add";
  const note = document.createElement("input"); note.placeholder = `${one[0].toUpperCase() + one.slice(1)} title (optional)`; note.maxLength = 200;
  note.setAttribute("aria-label", `${one} title`);
  const date = document.createElement("input"); date.type = "date"; date.setAttribute("aria-label", "Date");
  const today = toISO(new Date());
  date.value = today >= g.span.from && today <= g.span.to ? today : today < g.span.from ? g.span.from : g.span.to;
  date.min = g.span.from; date.max = g.span.to;
  const add = document.createElement("button"); add.type = "submit"; add.className = "primary small"; add.textContent = `+ Add ${one}`;
  const msg = document.createElement("p"); msg.className = "msg";
  form.append(note, date, add);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    add.disabled = true;
    const { error } = await db.from("goal_entries").insert({ goal_id: g.id, entry_date: date.value || today, note: note.value.trim() || null, amount: 1 });
    add.disabled = false;
    if (error) return flash(msg, friendlyError(error), true);
    loadGoalsTab();
  });
  wrap.append(form, msg);

  if (g.items.length) {
    const ul = document.createElement("ol"); ul.className = "goal-items";
    g.items.forEach((it, i) => {
      const li = document.createElement("li");
      const n = document.createElement("span"); n.className = "gi-n"; n.textContent = g.items.length - i;
      const t = document.createElement("span"); t.className = "gi-t"; t.textContent = it.note || `${one[0].toUpperCase() + one.slice(1)}`;
      const d = document.createElement("span"); d.className = "gi-d"; d.textContent = shortDate(parseISO(it.entry_date));
      const del = document.createElement("button"); del.type = "button"; del.className = "del"; del.textContent = "✕";
      del.setAttribute("aria-label", `Remove ${it.note || one}`);
      del.addEventListener("click", async () => {
        if (!confirm(`Remove “${it.note || one}”?`)) return;
        const { error } = await db.from("goal_entries").delete().eq("id", it.id);
        if (error) return flash(msg, friendlyError(error), true);
        loadGoalsTab();
      });
      li.append(n, t, d, del);
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
  }
  return wrap;
}

// ---------- New / edit goal dialog ----------
let editingGoal = null;
function syncGoalForm() {
  const k = $("gd-kind").value;
  $("gd-unit-wrap").hidden = k === "steps";
  $("gd-unit-text").hidden = k !== "count";
  $("gd-unit-dist").hidden = k !== "run_distance";
}
function openGoalDialog(g) {
  editingGoal = g || null;
  $("gd-heading").textContent = g ? "Edit goal" : `New goal for ${goalsYear}`;
  $("gd-title").value = g ? g.title : "";
  $("gd-kind").value = g ? g.kind : "count";
  $("gd-kind").disabled = !!g;
  $("gd-target").value = g ? g.target : "";
  $("gd-unit-text").value = g && g.kind === "count" ? g.unit : "";
  $("gd-unit-dist").value = g && g.kind === "run_distance" ? g.unit : prefs.distanceUnit;
  $("gd-delete").hidden = !g;
  $("gd-msg").textContent = "";
  syncGoalForm();
  $("goal-dialog").showModal();
}
$("gd-kind").addEventListener("change", syncGoalForm);
$("gd-cancel").addEventListener("click", () => $("goal-dialog").close());
$("goals-new").addEventListener("click", () => openGoalDialog(null));
$("goals-prev").addEventListener("click", () => { goalsYear--; loadGoalsTab(); });
$("goals-next").addEventListener("click", () => { goalsYear++; loadGoalsTab(); });
$("gd-delete").addEventListener("click", async () => {
  if (!editingGoal || !confirm(`Delete the goal “${editingGoal.title}”${editingGoal.items.length ? " and everything logged for it" : ""}?`)) return;
  const { error } = await db.from("yearly_goals").delete().eq("id", editingGoal.id);
  if (error) return flash($("gd-msg"), friendlyError(error), true);
  $("goal-dialog").close(); loadGoalsTab(); loadYearSteps();
});
$("goal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const kind = $("gd-kind").value;
  const unit = kind === "steps" ? "steps" : kind === "run_distance" ? $("gd-unit-dist").value : ($("gd-unit-text").value.trim() || "times");
  const row = { title: $("gd-title").value.trim(), target: Number($("gd-target").value), unit };
  flash($("gd-msg"), "Saving…");
  const { error } = editingGoal
    ? await db.from("yearly_goals").update(row).eq("id", editingGoal.id)
    : await db.from("yearly_goals").insert({ ...row, kind, year: goalsYear, sort: goalsList.length + 1 });
  if (error) return flash($("gd-msg"), friendlyError(error), true);
  $("goal-dialog").close(); loadGoalsTab(); loadYearSteps();
});
