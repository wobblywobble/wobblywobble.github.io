// "Records" tab: personal bests for every exercise you've logged.
const REP_RANGES = [
  { label: "1–3 reps", min: 1, max: 3 },
  { label: "4–6 reps", min: 4, max: 6 },
  { label: "7–10 reps", min: 7, max: 10 },
  { label: "11+ reps", min: 11, max: Infinity },
];
let recordsData = [];

$("records-search").addEventListener("input", renderRecords);
$("records-sort").value = localStorage.getItem("recordsSort") || "recent";
$("records-sort").addEventListener("change", () => { localStorage.setItem("recordsSort", $("records-sort").value); renderRecords(); });

async function loadRecords() {
  stale.records = false;
  const list = $("records-list");
  list.textContent = "Loading…";
  const { data, error } = await db.from("exercise_sets")
    .select("performed_on, exercise, set_number, sets, reps, weight, weight_unit, created_at")
    .order("performed_on", { ascending: false }).order("created_at", { ascending: false }).limit(5000);
  if (error) { list.textContent = friendlyError(error); return; }

  // Group by exercise name (case-insensitive); newest entries come first.
  const groups = new Map();
  for (const r of data) {
    const key = r.exercise.trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: r.exercise.trim(), rows: [] });
    groups.get(key).rows.push(r);
  }
  recordsData = [...groups.values()];
  renderRecords();
}

function summarize(g, unit) {
  const w = (r) => (r.weight == null ? null : weightIn(Number(r.weight), r.weight_unit || unit, unit));
  const weighted = g.rows.filter((r) => w(r) != null && w(r) > 0);
  const best = (rows) => rows.reduce((b, r) => (!b || w(r) > w(b) || (w(r) === w(b) && (r.reps || 0) > (b.reps || 0)) ? r : b), null);
  const maxRow = best(weighted);
  const ranges = REP_RANGES.map((rg) => ({ ...rg, row: best(weighted.filter((r) => r.reps >= rg.min && r.reps <= rg.max)) }));
  const mostReps = g.rows.reduce((b, r) => ((r.reps || 0) > (b?.reps || 0) ? r : b), null);
  const totalReps = g.rows.reduce((s, r) => s + (r.sets || 0) * (r.reps || 0), 0);
  const sessions = new Set(g.rows.map((r) => r.performed_on)).size;
  // Estimated one-rep max (Epley), only from sets of 10 reps or fewer.
  const e1rm = weighted.filter((r) => r.reps && r.reps <= 10)
    .reduce((m, r) => Math.max(m, r.reps === 1 ? w(r) : w(r) * (1 + r.reps / 30)), 0);
  return { w, maxRow, ranges, mostReps, totalReps, sessions, e1rm, last: g.rows[0].performed_on, bodyweightOnly: !weighted.length };
}

function renderRecords() {
  const unit = prefs.weightUnit;
  const list = $("records-list");
  list.replaceChildren();
  if (!recordsData.length) {
    const p = document.createElement("p"); p.className = "empty-chart";
    p.textContent = "No exercises logged yet. Add exercises when you log a workout on the Week tab, and your records show up here.";
    list.appendChild(p); return;
  }
  const q = $("records-search").value.trim().toLowerCase();
  let items = recordsData.filter((g) => g.name.toLowerCase().includes(q)).map((g) => ({ g, s: summarize(g, unit) }));
  const sort = $("records-sort").value;
  if (sort === "name") items.sort((a, b) => a.g.name.localeCompare(b.g.name));
  else if (sort === "heaviest") items.sort((a, b) => (b.s.maxRow ? b.s.w(b.s.maxRow) : -1) - (a.s.maxRow ? a.s.w(a.s.maxRow) : -1));
  else items.sort((a, b) => (a.s.last < b.s.last ? 1 : a.s.last > b.s.last ? -1 : 0));
  if (!items.length) { const p = document.createElement("p"); p.className = "msg"; p.textContent = "No exercises match your search."; list.appendChild(p); return; }

  const wt = (v) => `${round(v, 1).toLocaleString()} ${unit}`;
  const day = (iso) => fmt(parseISO(iso), { month: "short", day: "numeric", year: "numeric" });

  for (const { g, s } of items) {
    const card = document.createElement("section");
    card.className = "card record";

    const head = document.createElement("div"); head.className = "record-head";
    const h = document.createElement("h2"); h.textContent = g.name;
    const meta = document.createElement("span"); meta.className = "tile-sub";
    meta.textContent = `${s.sessions} session${s.sessions === 1 ? "" : "s"} · last ${shortDate(parseISO(s.last))}`;
    head.append(h, meta);

    const top = document.createElement("div"); top.className = "record-top";
    if (s.maxRow) {
      top.appendChild(tile("Max weight", wt(s.w(s.maxRow)), `${s.maxRow.reps ?? "?"} reps · ${day(s.maxRow.performed_on)}`));
      if (s.e1rm) top.appendChild(tile("Est. 1-rep max", wt(s.e1rm), "estimated from your best set"));
    }
    if (s.mostReps?.reps) top.appendChild(tile("Most reps in a set", String(s.mostReps.reps),
      `${s.mostReps.weight != null ? "@ " + wt(s.w(s.mostReps)) : "bodyweight"} · ${day(s.mostReps.performed_on)}`));
    if (s.bodyweightOnly) top.appendChild(tile("Total reps", stepsText(s.totalReps), "all time"));
    card.append(head, top);

    if (!s.bodyweightOnly) {
      const table = document.createElement("table"); table.className = "rep-table";
      const hr = table.createTHead().insertRow();
      ["Rep range", "Heaviest", "Reps", "Date"].forEach((t) => { const th = document.createElement("th"); th.textContent = t; hr.appendChild(th); });
      const body = table.createTBody();
      for (const rg of s.ranges) {
        const tr = body.insertRow();
        tr.insertCell().textContent = rg.label;
        if (rg.row) {
          tr.insertCell().textContent = wt(s.w(rg.row));
          tr.insertCell().textContent = String(rg.row.reps);
          tr.insertCell().textContent = shortDate(parseISO(rg.row.performed_on));
        } else {
          const td = tr.insertCell(); td.colSpan = 3; td.className = "none"; td.textContent = "—";
        }
      }
      card.appendChild(table);
    }

    // Recent sessions
    const det = document.createElement("details"); det.className = "table-view";
    const sum = document.createElement("summary"); sum.textContent = "Recent sessions";
    det.appendChild(sum);
    const byDay = new Map();
    for (const r of g.rows) { if (!byDay.has(r.performed_on)) byDay.set(r.performed_on, []); byDay.get(r.performed_on).push(r); }
    const ul = document.createElement("div"); ul.className = "sessions";
    [...byDay.entries()].slice(0, 12).forEach(([d, rows]) => {
      const line = document.createElement("div"); line.className = "entry";
      const a = document.createElement("span"); a.textContent = day(d);
      const b = document.createElement("span"); b.className = "entry-val";
      const done = rows.filter((r) => r.reps != null || r.weight != null);
      b.textContent = done.length ? setsSummary(done.map((r) => (r.weight == null ? r : { ...r, weight: round(s.w(r), 1), weight_unit: unit }))) : "done";
      line.append(a, b); ul.appendChild(line);
    });
    det.appendChild(ul);
    card.appendChild(det);
    list.appendChild(card);
  }
}
