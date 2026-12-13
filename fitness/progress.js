// "Progress" tab: weekly trends over 12 weeks / 6 months / 1 year.
let progressWeeks = Number(localStorage.getItem("progressWeeks") || 12);

document.querySelectorAll("#progress-range button").forEach((b) => {
  b.setAttribute("aria-pressed", String(Number(b.dataset.weeks) === progressWeeks));
  b.addEventListener("click", () => {
    progressWeeks = Number(b.dataset.weeks);
    localStorage.setItem("progressWeeks", progressWeeks);
    document.querySelectorAll("#progress-range button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    loadProgress();
  });
});

function tile(label, value, sub) {
  const el = document.createElement("div");
  el.className = "tile";
  const l = document.createElement("div"); l.className = "tile-label"; l.textContent = label;
  const v = document.createElement("div"); v.className = "tile-value"; v.textContent = value;
  el.append(l, v);
  if (sub) { const s = document.createElement("div"); s.className = "tile-sub"; s.textContent = sub; el.appendChild(s); }
  return el;
}

async function loadProgress() {
  stale.progress = false;
  const thisWeek = mondayOf(new Date());
  const rangeStart = addDays(thisWeek, -7 * (progressWeeks - 1));
  const historyStart = addDays(thisWeek, -7 * 104); // 2 years back, for the streak
  const msg = $("progress-msg");
  msg.textContent = "Loading…";

  const { data, error } = await db
    .from("workouts")
    .select("workout_date, type, duration_min, distance, distance_unit")
    .gte("workout_date", toISO(historyStart < rangeStart ? historyStart : rangeStart))
    .lte("workout_date", toISO(addDays(thisWeek, 6)))
    .order("workout_date");
  if (error) { msg.textContent = friendlyError(error); return; }
  msg.textContent = "";
  const [{ data: stepRows }, { data: allSteps }, { data: puRows }, { data: puTotal }] = await Promise.all([
    db.from("daily_steps").select("day, steps").gte("day", toISO(rangeStart)).order("day"),
    db.rpc("total_steps"),
    db.from("exercise_sets").select("performed_on, sets, reps").ilike("exercise", "pull-up").gte("performed_on", toISO(rangeStart)),
    db.rpc("total_pullups"),
  ]);

  // Bucket by week (index 0 = oldest week in range).
  const weeks = Array.from({ length: progressWeeks }, (_, i) => addDays(rangeStart, 7 * i));
  const idx = (iso) => Math.floor((parseISO(iso) - rangeStart) / (7 * 864e5) + 1e-6);
  const unit = prefs.distanceUnit;
  const count = {}, minutes = {};
  for (const k of Object.keys(TYPES)) { count[k] = weeks.map(() => 0); minutes[k] = weeks.map(() => 0); }
  const distance = weeks.map(() => 0);
  const inRange = data.filter((r) => r.workout_date >= toISO(rangeStart));
  for (const r of inRange) {
    const i = idx(r.workout_date);
    if (i < 0 || i >= progressWeeks) continue;
    count[r.type][i] += 1;
    minutes[r.type][i] += r.duration_min || 0;
    if (r.distance != null) distance[i] += distanceIn(Number(r.distance), r.distance_unit, unit);
  }

  // ---- Headline numbers ----
  const thisWeekCount = Object.values(count).reduce((s, v) => s + v[progressWeeks - 1], 0);
  let avgText = "—", avgSub = "no workouts yet";
  if (inRange.length) {
    const firstWeek = mondayOf(parseISO(inRange[0].workout_date));
    const nWeeks = Math.round((thisWeek - firstWeek) / (7 * 864e5)) + 1;
    avgText = String(round(inRange.length / nWeeks, 1));
    avgSub = `workouts over ${nWeeks} week${nWeeks === 1 ? "" : "s"}`;
  }
  const streak = await loadStreak();
  const totalDist = distance.reduce((s, v) => s + v, 0);
  const stepsPerWeek = weeks.map(() => 0);
  for (const r of stepRows || []) { const i = idx(r.day); if (i >= 0 && i < progressWeeks) stepsPerWeek[i] += r.steps || 0; }
  const rangeSteps = stepsPerWeek.reduce((a, v) => a + v, 0);
  const allTimeSteps = Number(allSteps) || 0;
  const pullupsPerWeek = weeks.map(() => 0);
  for (const r of puRows || []) { const i = idx(r.performed_on); if (i >= 0 && i < progressWeeks) pullupsPerWeek[i] += (r.sets || 0) * (r.reps || 0); }
  const totalMin = Object.values(minutes).flat().reduce((s, v) => s + v, 0);

  const tiles = $("progress-tiles");
  tiles.replaceChildren(
    tile("This week", String(thisWeekCount), thisWeekCount === 1 ? "workout" : "workouts"),
    tile("Weekly average", avgText, avgSub),
    tile("Week streak", String(streak), streak === 1 ? "week in a row" : "weeks in a row"),
    tile("Running", `${round(totalDist, 1)} ${unit}`, `${minutesText(totalMin)} active in total`),
    tile("Steps", stepsText(rangeSteps), `in this period · ${stepsText(rangeSteps / Math.max(1, (stepRows || []).length))} a day`),
    tile("All-time steps", stepsText(allTimeSteps), "since you connected Garmin"),
    tile("Pull-ups", stepsText(pullupsPerWeek.reduce((a, v) => a + v, 0)), `in this period · ${stepsText(Number(puTotal) || 0)} all time`)
  );

  // ---- Charts ----
  const weekTitle = (i) => `Week of ${fmt(weeks[i], { month: "short", day: "numeric", year: "numeric" })}`;
  const xLabel = (d) => shortDate(d);
  const types = Object.entries(TYPES);

  columnChart($("chart-workouts"), {
    labels: weeks, integer: true, xLabel, title: weekTitle,
    series: types.map(([k, t]) => ({ name: t.label, color: t.color, values: count[k] })),
    format: (v) => String(v),
    emptyText: "No workouts in this period yet. Log one on the Log tab!",
    ariaLabel: "Workouts per week by type",
  });
  columnChart($("chart-minutes"), {
    labels: weeks, integer: true, xLabel, title: weekTitle,
    series: types.map(([k, t]) => ({ name: t.label, color: t.color, values: minutes[k] })),
    format: (v) => minutesText(v),
    emptyText: "No workout minutes logged in this period yet.",
    ariaLabel: "Active minutes per week by type",
  });
  columnChart($("chart-pullups"), {
    labels: weeks, integer: true, xLabel, title: weekTitle,
    series: [{ name: "Pull-ups", color: ACCENT.teal, values: pullupsPerWeek }],
    format: (v) => stepsText(v),
    emptyText: "No pull-ups logged yet. Add a Pull-up exercise when you log a workout.",
    ariaLabel: "Pull-ups per week",
  });
  columnChart($("chart-steps"), {
    labels: weeks, integer: true, xLabel, title: weekTitle,
    series: [{ name: "Steps", color: ACCENT.orange, values: stepsPerWeek }],
    format: (v) => stepsText(v),
    emptyText: "No steps yet. Connect Garmin under Connections to import them.",
    ariaLabel: "Steps per week",
  });
  $("distance-title").textContent = `Running distance per week (${unit})`;
  columnChart($("chart-distance"), {
    labels: weeks, xLabel, title: weekTitle,
    series: [{ name: "Running", color: TYPES.running.color, values: distance.map((v) => round(v, 2)) }],
    format: (v) => `${round(v, 1)} ${unit}`,
    emptyText: "No running distance logged in this period yet.",
    ariaLabel: "Running distance per week",
  });
}
