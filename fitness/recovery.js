// "Recovery" tab: Oura sleep and readiness.
let recoveryDays = Number(localStorage.getItem("recoveryDays") || 30);

document.querySelectorAll("#recovery-range button").forEach((b) => {
  b.setAttribute("aria-pressed", String(Number(b.dataset.days) === recoveryDays));
  b.addEventListener("click", () => {
    recoveryDays = Number(b.dataset.days);
    localStorage.setItem("recoveryDays", recoveryDays);
    document.querySelectorAll("#recovery-range button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    loadRecovery();
  });
});

function hoursText(sec) {
  if (sec == null) return "—";
  const m = Math.round(sec / 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

async function loadRecovery() {
  stale.recovery = false;
  const start = toISO(addDays(new Date(), -recoveryDays + 1));
  const { data, error } = await db.from("daily_recovery")
    .select("day, sleep_seconds, sleep_efficiency, sleep_score, readiness_score")
    .gte("day", start).order("day");
  const tiles = $("recovery-tiles");
  if (error) { tiles.textContent = friendlyError(error); return; }

  const nights = data.filter((r) => r.sleep_seconds);
  const ready = data.filter((r) => r.readiness_score != null);
  const last = nights[nights.length - 1];
  const avg = (arr, f) => arr.length ? arr.reduce((s, r) => s + f(r), 0) / arr.length : null;
  tiles.replaceChildren(
    tile("Last night", last ? hoursText(last.sleep_seconds) : "—",
      last ? `${fmt(parseISO(last.day), { weekday: "short", month: "short", day: "numeric" })}${last.sleep_score != null ? ` · sleep score ${last.sleep_score}` : ""}` : "no sleep data yet"),
    tile("Average sleep", nights.length ? hoursText(avg(nights, (r) => r.sleep_seconds)) : "—", `over ${nights.length} night${nights.length === 1 ? "" : "s"}`),
    tile("Readiness", ready.length ? String(ready[ready.length - 1].readiness_score) : "—",
      ready.length ? `latest · average ${Math.round(avg(ready, (r) => r.readiness_score))}` : "no readiness data yet"),
  );

  // Sleep per night: one column per night, in hours.
  const days = [];
  for (let d = parseISO(start); toISO(d) <= toISO(new Date()); d = addDays(d, 1)) days.push(d);
  const byDay = Object.fromEntries(data.map((r) => [r.day, r]));
  columnChart($("chart-sleep"), {
    labels: days, xLabel: (d) => shortDate(d),
    title: (i) => fmt(days[i], { weekday: "short", month: "short", day: "numeric" }),
    series: [{ name: "Sleep", color: ACCENT.teal, values: days.map((d) => round((byDay[toISO(d)]?.sleep_seconds || 0) / 3600, 2)) }],
    format: (h) => hoursText(h * 3600),
    emptyText: "No sleep data yet. Connect Oura under Connections to import it.",
    ariaLabel: "Hours of sleep per night",
  });
  lineChart($("chart-readiness"), {
    points: ready.map((r) => ({ date: parseISO(r.day), value: r.readiness_score })),
    color: ACCENT.sage, seriesName: "Readiness", format: (v) => String(Math.round(v)),
    emptyText: "No readiness scores yet. Connect Oura under Connections to import them.",
    ariaLabel: "Oura readiness score over time",
  });
}
