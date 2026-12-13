// "Weight" tab: log body weight and see it over time.
let weightDays = Number(localStorage.getItem("weightDays") ?? 90);
let weightRows = [];
let showAllWeights = false;
const WEIGHT_COLOR = ACCENT.sage;

$("bw-date").value = toISO(new Date());
$("bw-unit").value = prefs.weightUnit;
$("bw-unit").addEventListener("change", () => { prefs.weightUnit = $("bw-unit").value; renderWeights(); });

document.querySelectorAll("#weight-range button").forEach((b) => {
  b.setAttribute("aria-pressed", String(Number(b.dataset.days) === weightDays));
  b.addEventListener("click", () => {
    weightDays = Number(b.dataset.days);
    localStorage.setItem("weightDays", weightDays);
    document.querySelectorAll("#weight-range button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderWeights();
  });
});

$("weight-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter, msg = $("weight-msg");
  btn.disabled = true;
  flash(msg, "Saving…");
  // One entry per day: saving again on the same date replaces it.
  const { error } = await db.from("body_weights").upsert(
    { measured_on: $("bw-date").value, weight: Number($("bw-value").value), unit: $("bw-unit").value },
    { onConflict: "user_id,measured_on" }
  );
  btn.disabled = false;
  if (error) return flash(msg, friendlyError(error), true);
  flash(msg, "Saved ✅");
  $("bw-value").value = "";
  loadWeights();
});

async function loadWeights() {
  stale.weight = false;
  const { data, error } = await db.from("body_weights").select("id, measured_on, weight, unit").order("measured_on");
  if (error) { $("weight-tiles").textContent = friendlyError(error); return; }
  weightRows = data;
  renderWeights();
}

function renderWeights() {
  const unit = prefs.weightUnit;
  const all = weightRows.map((r) => ({ id: r.id, date: parseISO(r.measured_on), value: round(weightIn(Number(r.weight), r.unit, unit), 1) }));
  const cutoff = weightDays ? toISO(addDays(new Date(), -weightDays)) : "";
  const pts = all.filter((p) => toISO(p.date) >= cutoff);
  const f = (v) => `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit}`;

  // ---- Headline numbers ----
  const tiles = $("weight-tiles");
  tiles.replaceChildren();
  if (all.length) {
    const latest = all[all.length - 1];
    tiles.appendChild(tile("Latest", f(latest.value), fmt(latest.date, { month: "short", day: "numeric", year: "numeric" })));
    if (pts.length > 1) {
      const diff = round(pts[pts.length - 1].value - pts[0].value, 1);
      const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
      tiles.appendChild(tile("Change", `${sign}${f(Math.abs(diff))}`, `since ${shortDate(pts[0].date)}`));
      const vals = pts.map((p) => p.value);
      const num = (v) => v.toLocaleString(undefined, { maximumFractionDigits: 1 });
      tiles.appendChild(tile("Range", `${num(Math.min(...vals))}–${num(Math.max(...vals))}`, `${unit} · lowest–highest`));
    }
  }

  lineChart($("chart-weight"), {
    points: pts, color: WEIGHT_COLOR, format: f, seriesName: "Weight",
    emptyText: all.length ? "No entries in this period. Try a longer range." : "Log your first weight above to start your chart.",
    ariaLabel: "Body weight over time",
  });

  // ---- Entries list (newest first) ----
  const list = $("weight-list");
  list.replaceChildren();
  const recent = [...all].reverse();
  const shown = showAllWeights ? recent : recent.slice(0, 10);
  if (!recent.length) { const e = document.createElement("div"); e.className = "empty"; e.textContent = "No entries yet."; list.appendChild(e); }
  recent.forEach((p, i) => {
    if (!shown.includes(p)) return;
    const row = document.createElement("div");
    row.className = "entry";
    const d = document.createElement("span"); d.textContent = fmt(p.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const v = document.createElement("span"); v.className = "entry-val"; v.textContent = f(p.value);
    const prev = recent[i + 1];
    const ch = document.createElement("span"); ch.className = "entry-change";
    if (prev) { const dd = round(p.value - prev.value, 1); ch.textContent = dd === 0 ? "±0" : (dd > 0 ? "+" : "−") + Math.abs(dd); }
    const del = document.createElement("button");
    del.className = "del"; del.textContent = "✕"; del.title = "Delete"; del.setAttribute("aria-label", "Delete entry");
    del.addEventListener("click", async () => {
      if (!confirm(`Delete the entry for ${shortDate(p.date)}?`)) return;
      const { error } = await db.from("body_weights").delete().eq("id", p.id);
      if (error) return alert(error.message);
      loadWeights();
    });
    row.append(d, v, ch, del);
    list.appendChild(row);
  });
  if (recent.length > 10) {
    const more = document.createElement("button");
    more.className = "link-btn"; more.style.marginTop = ".6rem";
    more.textContent = showAllWeights ? "Show fewer" : `Show all ${recent.length} entries`;
    more.addEventListener("click", () => { showAllWeights = !showAllWeights; renderWeights(); });
    list.appendChild(more);
  }
}
