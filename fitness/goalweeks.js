// Weekly goal tracker: which weeks you hit EVERY goal, and a prompt to raise your goals
// each time you string together 4, 8, 12… complete weeks.
const GOAL_WEEKS_SHOWN = 12;
const MILESTONE = 4;

function goalsForWeek(history, weekISO) {
  // Latest goals that started on or before this week; weeks before any history use the earliest.
  let pick = null;
  for (const h of history) if (h.effective_from <= weekISO) pick = h;
  return pick || history[0] || goals;
}

async function loadGoalWeeks() {
  const thisWeek = mondayOf(new Date());
  const from = addDays(thisWeek, -7 * 52);
  const [{ data: hist }, { data: wk }, { data: st }] = await Promise.all([
    db.from("goal_history").select("*").order("effective_from").order("created_at"),
    db.from("workouts").select("workout_date, type, duration_min, distance, distance_unit").gte("workout_date", toISO(from)),
    db.from("daily_steps").select("day, steps").gte("day", toISO(from)),
  ]);
  const history = (hist || []).map((h) => ({ ...h, run_distance: Number(h.run_distance) }));
  const hasSteps = (st || []).length > 0;

  // Totals per week (Monday ISO date → totals).
  const weeks = {};
  const w = (iso) => (weeks[toISO(mondayOf(parseISO(iso)))] ??= { workouts: 0, minutes: 0, runs: [], steps: 0, stepDays: 0 });
  for (const r of wk || []) {
    const t = w(r.workout_date);
    t.workouts += 1; t.minutes += r.duration_min || 0;
    if (r.type === "running" && r.distance != null) t.runs.push(r);
  }
  for (const r of st || []) { const t = w(r.day); t.steps += r.steps || 0; t.stepDays += 1; }

  const judge = (weekDate) => {
    const iso = toISO(weekDate);
    const g = goalsForWeek(history, iso);
    const t = weeks[iso] || { workouts: 0, minutes: 0, runs: [], steps: 0, stepDays: 0 };
    const dist = t.runs.reduce((s, r) => s + distanceIn(Number(r.distance), r.distance_unit, g.run_unit), 0);
    const checks = [
      { name: "Workouts", ok: t.workouts >= g.workouts_per_week },
      { name: "Minutes", ok: t.minutes >= g.minutes_per_week },
      { name: "Running", ok: dist >= g.run_distance - 1e-9 },
    ];
    // Steps only count once Garmin is sending them.
    if (hasSteps) checks.push({ name: "Steps", ok: t.steps >= g.steps_per_day * 7 });
    const met = checks.filter((c) => c.ok).length;
    return { iso, date: weekDate, all: met === checks.length, met, of: checks.length, checks };
  };

  // Current week counts once it's complete; otherwise it's "in progress".
  const current = judge(thisWeek);
  const past = [];
  for (let i = 1; i <= 52; i++) past.push(judge(addDays(thisWeek, -7 * i)));
  let streak = current.all ? 1 : 0;
  for (const wkInfo of past) { if (wkInfo.all) streak++; else break; }
  const streakEnd = current.all ? current.iso : past[0].iso;

  renderGoalWeeks([...past.slice(0, GOAL_WEEKS_SHOWN - 1).reverse(), current], streak);
  // The most recent 4 / 8 / 12… milestone in this streak, and the week it was reached.
  if (streak >= MILESTONE) {
    const reached = Math.floor(streak / MILESTONE) * MILESTONE;
    const streakStart = addDays(parseISO(streakEnd), -7 * (streak - 1));
    maybePromptRaise(reached, toISO(addDays(streakStart, 7 * (reached - 1))));
  }
}

function renderGoalWeeks(list, streak) {
  $("gw-streak").textContent = String(streak);
  $("gw-streak-label").textContent = streak === 1 ? "week in a row with every goal hit" : "weeks in a row with every goal hit";
  const done = list.filter((x) => x.all).length;
  const next = MILESTONE - (streak % MILESTONE);
  $("gw-sub").textContent = `${done} of the last ${list.length} weeks complete · ` +
    (streak ? `${next} more week${next === 1 ? "" : "s"} to your next level-up` : `hit every goal ${MILESTONE} weeks running to level up`);
  const row = $("gw-weeks");
  row.replaceChildren();
  list.forEach((x, i) => {
    const isCurrent = i === list.length - 1;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "gw-cell " + (x.all ? "done" : isCurrent ? "current" : x.met ? "partial" : "missed");
    cell.textContent = x.all ? "✓" : `${x.met}/${x.of}`;
    const status = x.all ? "every goal hit" : isCurrent ? "in progress" : `${x.met} of ${x.of} goals hit`;
    cell.setAttribute("aria-label", `Week of ${shortDate(x.date)}: ${status}`);
    const tipShow = () => {
      const r = cell.getBoundingClientRect();
      showTip(r.left + r.width / 2, r.top, `Week of ${shortDate(x.date)}`,
        [{ name: status, value: "" }, ...x.checks.map((c) => ({ name: c.name, value: c.ok ? "✓" : "✗" }))]);
    };
    cell.addEventListener("pointerenter", tipShow);
    cell.addEventListener("click", tipShow);
    cell.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideTip(); });
    const lbl = document.createElement("span"); lbl.className = "gw-date";
    lbl.textContent = isCurrent ? "Now" : shortDate(x.date).replace(/ /, " ");
    const wrap = document.createElement("div"); wrap.className = "gw-col";
    wrap.append(cell, lbl);
    row.appendChild(wrap);
  });
}

// ---------- "Raise your goals" prompt ----------
function suggestGoals(g) {
  const r5 = (n) => Math.round(n / 5) * 5, r500 = (n) => Math.round(n / 500) * 500, rHalf = (n) => Math.round(n * 2) / 2;
  return {
    workouts_per_week: Math.min(50, g.workouts_per_week + 1),
    minutes_per_week: Math.max(g.minutes_per_week + 10, r5(g.minutes_per_week * 1.1)),
    run_distance: Math.max(g.run_distance + 0.5, rHalf(g.run_distance * 1.1)),
    run_unit: g.run_unit,
    steps_per_day: Math.min(100000, Math.max(g.steps_per_day + 500, r500(g.steps_per_day * 1.1))),
    steps_per_year: g.steps_per_year, // the yearly goal stays as you set it
  };
}
let pendingMilestone = null;

function maybePromptRaise(streak, milestoneWeek) {
  if (goalPromptWeek && goalPromptWeek >= milestoneWeek) return; // already asked for this milestone
  if ($("raise-dialog").open) return;
  pendingMilestone = milestoneWeek;
  const next = suggestGoals(goals);
  $("raise-title").textContent = `${streak} weeks of hitting every goal 🎉`;
  $("raise-sub").textContent = `You've hit every weekly goal ${streak} weeks running. Ready to raise the bar? Here's a suggestion, about 10% higher:`;
  const rows = [
    ["Workouts per week", goals.workouts_per_week, next.workouts_per_week, ""],
    ["Active minutes per week", goals.minutes_per_week, next.minutes_per_week, " min"],
    ["Running per week", goals.run_distance, next.run_distance, ` ${goals.run_unit}`],
    ["Steps per day", stepsText(goals.steps_per_day), stepsText(next.steps_per_day), ""],
  ];
  const list = $("raise-list");
  list.replaceChildren();
  for (const [name, a, b, u] of rows) {
    const li = document.createElement("div"); li.className = "raise-row";
    const n = document.createElement("span"); n.textContent = name;
    const v = document.createElement("span"); v.className = "raise-val";
    const old = document.createElement("s"); old.textContent = `${a}${u}`;
    v.append(old, ` → ${b}${u}`);
    li.append(n, v); list.appendChild(li);
  }
  $("raise-dialog")._next = next;
  $("raise-dialog").showModal();
}

async function markPrompted() {
  if (!pendingMilestone) return;
  goalPromptWeek = pendingMilestone;
  await db.from("user_goals").upsert({ ...goals, goal_prompt_week: pendingMilestone, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  pendingMilestone = null;
}

$("raise-accept").addEventListener("click", async () => {
  const msg = $("raise-msg");
  flash(msg, "Saving…");
  const error = await saveGoals($("raise-dialog")._next);
  if (error) return flash(msg, friendlyError(error), true);
  await markPrompted();
  $("raise-dialog").close();
  loadWeek();
});
$("raise-custom").addEventListener("click", async () => {
  await markPrompted();
  $("raise-dialog").close();
  const next = $("raise-dialog")._next;
  $("edit-goals").click(); // opens the goals editor, then pre-fill the suggestions
  $("g-workouts").value = next.workouts_per_week;
  $("g-minutes").value = next.minutes_per_week;
  $("g-distance").value = next.run_distance;
  $("g-steps").value = next.steps_per_day;
});
$("raise-later").addEventListener("click", async () => { await markPrompted(); $("raise-dialog").close(); });
