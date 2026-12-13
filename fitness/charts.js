// Small hand-built SVG charts: stacked columns and a line, each with
// tap/hover tooltips and a "Show as table" view.
const SVG_NS = "http://www.w3.org/2000/svg";
const INK = { text: "#191919", muted: "#666666", grid: "#ececec", surface: "#ffffff", hover: "#f3f4f6" };
const charts = new Set(); // re-drawn when the screen size changes

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function niceTicks(min, max, count = 4, integer = false) {
  if (max === min) max = min + (integer ? 4 : 1);
  let step = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(step));
  const r = step / mag;
  step = (r >= 7.5 ? 10 : r >= 3.5 ? 5 : r >= 1.5 ? 2 : 1) * mag;
  if (integer) step = Math.max(1, Math.round(step));
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(round(v, 6));
  return ticks;
}

function tickText(v) { return v >= 10000 ? `${round(v / 1000, 1)}K` : v.toLocaleString(); }

// ---------- Tooltip ----------
const tip = $("tooltip");
function showTip(x, y, title, rows) {
  tip.replaceChildren();
  const h = document.createElement("div"); h.className = "tip-title"; h.textContent = title;
  tip.appendChild(h);
  for (const r of rows) {
    const line = document.createElement("div"); line.className = "tip-row";
    if (r.color) { const d = document.createElement("span"); d.className = "dot"; d.style.background = r.color; line.appendChild(d); }
    const name = document.createElement("span"); name.className = "tip-name"; name.textContent = r.name;
    const val = document.createElement("span"); val.className = "tip-val"; val.textContent = r.value;
    line.append(name, val);
    tip.appendChild(line);
  }
  tip.hidden = false;
  const w = tip.offsetWidth, h2 = tip.offsetHeight;
  let left = x + 12, top = y - h2 - 12;
  if (left + w > window.innerWidth - 8) left = x - w - 12;
  if (left < 8) left = 8;
  if (top < 8) top = y + 16;
  tip.style.left = `${left + window.scrollX}px`;
  tip.style.top = `${top + window.scrollY}px`;
}
function hideTip() { tip.hidden = true; }
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".chart svg")) hideTip(); });
window.addEventListener("scroll", hideTip, { passive: true });

// ---------- Table view ----------
function tableView(headers, rows) {
  const det = document.createElement("details");
  det.className = "table-view";
  const sum = document.createElement("summary"); sum.textContent = "Show as table";
  const table = document.createElement("table");
  const thead = table.createTHead().insertRow();
  headers.forEach((h) => { const th = document.createElement("th"); th.textContent = h; thead.appendChild(th); });
  const body = table.createTBody();
  rows.forEach((r) => { const tr = body.insertRow(); r.forEach((c) => (tr.insertCell().textContent = c)); });
  det.append(sum, table);
  return det;
}

function legend(series) {
  const box = document.createElement("div");
  box.className = "legend";
  for (const s of series) {
    const item = document.createElement("span");
    const d = document.createElement("span"); d.className = "dot"; d.style.background = s.color;
    item.append(d, s.name);
    box.appendChild(item);
  }
  return box;
}

function emptyNote(el, text) {
  el.replaceChildren();
  const p = document.createElement("p"); p.className = "empty-chart"; p.textContent = text;
  el.appendChild(p);
}

// ---------- Stacked column chart ----------
// opts: { labels: [Date], series: [{name, color, values}], format(v), title(i), xLabel(d), emptyText }
function columnChart(el, opts) {
  const draw = () => {
    el.replaceChildren();
    const n = opts.labels.length;
    const totals = opts.labels.map((_, i) => opts.series.reduce((s, ser) => s + ser.values[i], 0));
    if (!totals.some((t) => t > 0)) return emptyNote(el, opts.emptyText || "Nothing logged in this period yet.");
    if (opts.series.length > 1) el.appendChild(legend(opts.series));

    const W = Math.max(260, el.clientWidth), H = 190;
    const m = { l: 34, r: 6, t: 10, b: 24 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const ticks = niceTicks(0, Math.max(...totals), 4, opts.integer);
    const yMax = ticks[ticks.length - 1];
    const y = (v) => m.t + ph - (v / yMax) * ph;
    const band = pw / n;
    const bw = Math.min(24, Math.max(3, band * 0.62));

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": opts.ariaLabel || "" });
    const hoverBg = svgEl("rect", { y: m.t, height: ph, width: band, fill: INK.hover, rx: 6, visibility: "hidden" });
    svg.appendChild(hoverBg);

    for (const t of ticks) {
      svg.appendChild(svgEl("line", { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: INK.grid, "stroke-width": 1 }));
      const tx = svgEl("text", { x: m.l - 6, y: y(t) + 4, "text-anchor": "end", class: "axis" });
      tx.textContent = tickText(t);
      svg.appendChild(tx);
    }

    const every = Math.ceil(n / Math.max(1, Math.floor(pw / 52)));
    for (let i = 0; i < n; i++) {
      const cx = m.l + band * i + band / 2;
      // segments bottom-up, 2px surface gap between them, rounded top on the last one
      const segs = opts.series.map((s) => ({ v: s.values[i], color: s.color })).filter((s) => s.v > 0);
      let base = 0;
      segs.forEach((s, k) => {
        const y0 = y(base), y1 = y(base + s.v);
        const top = k === segs.length - 1;
        const hgt = Math.max(1, y0 - y1 - (k > 0 ? 2 : 0));
        const yTop = y0 - (k > 0 ? 2 : 0) - hgt;
        const r = top ? Math.min(4, hgt, bw / 2) : 0;
        const x0 = cx - bw / 2, x1 = cx + bw / 2, yb = yTop + hgt;
        const d = `M${x0},${yb} L${x0},${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} L${x1 - r},${yTop} Q${x1},${yTop} ${x1},${yTop + r} L${x1},${yb} Z`;
        svg.appendChild(svgEl("path", { d, fill: s.color }));
        base += s.v;
      });
      if ((n - 1 - i) % every === 0) {
        const tx = svgEl("text", { x: cx, y: H - 6, "text-anchor": "middle", class: "axis" });
        tx.textContent = opts.xLabel(opts.labels[i]);
        svg.appendChild(tx);
      }
    }
    // Label only the latest column's total.
    if (totals[n - 1] > 0) {
      const tx = svgEl("text", { x: m.l + band * (n - 1) + band / 2, y: y(totals[n - 1]) - 5, "text-anchor": "middle", class: "value" });
      tx.textContent = opts.format(totals[n - 1]);
      svg.appendChild(tx);
    }

    // One big invisible hit area; nearest column wins.
    const hit = svgEl("rect", { x: m.l, y: 0, width: pw, height: H, fill: "transparent" });
    svg.appendChild(hit);
    const onPoint = (e) => {
      const rect = svg.getBoundingClientRect();
      const i = Math.min(n - 1, Math.max(0, Math.floor((e.clientX - rect.left - m.l) / band)));
      hoverBg.setAttribute("x", m.l + band * i);
      hoverBg.setAttribute("visibility", "visible");
      const rows = opts.series.length > 1
        ? opts.series.filter((s) => s.values[i] > 0).map((s) => ({ name: s.name, value: opts.format(s.values[i]), color: s.color }))
        : [];
      rows.push({ name: "Total", value: opts.format(totals[i]) });
      showTip(e.clientX, e.clientY, opts.title(i), rows);
    };
    hit.addEventListener("pointermove", onPoint);
    hit.addEventListener("pointerdown", onPoint);
    svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { hideTip(); hoverBg.setAttribute("visibility", "hidden"); } });

    el.appendChild(svg);
    el.appendChild(tableView(
      ["Week of", ...(opts.series.length > 1 ? opts.series.map((s) => s.name) : []), "Total"],
      opts.labels.map((d, i) => [shortDate(d), ...(opts.series.length > 1 ? opts.series.map((s) => opts.format(s.values[i])) : []), opts.format(totals[i])]).reverse()
    ));
  };
  el._draw = draw;
  charts.add(el);
  draw();
}

// ---------- Line chart ----------
// opts: { points: [{date: Date, value}], color, format(v), emptyText, ariaLabel }
function lineChart(el, opts) {
  const draw = () => {
    el.replaceChildren();
    const pts = opts.points;
    if (!pts.length) return emptyNote(el, opts.emptyText || "Nothing logged in this period yet.");

    const W = Math.max(260, el.clientWidth), H = 210;
    const m = { l: 40, r: 14, t: 22, b: 24 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const vals = pts.map((p) => p.value);
    const ticks = niceTicks(Math.min(...vals), Math.max(...vals), 4);
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    let t0 = pts[0].date.getTime(), t1 = pts[pts.length - 1].date.getTime();
    if (t0 === t1) { t0 -= 3 * 864e5; t1 += 3 * 864e5; }
    const x = (d) => m.l + ((d.getTime() - t0) / (t1 - t0)) * pw;
    const y = (v) => m.t + ph - ((v - y0) / (y1 - y0)) * ph;

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": opts.ariaLabel || "" });
    for (const t of ticks) {
      svg.appendChild(svgEl("line", { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: INK.grid, "stroke-width": 1 }));
      const tx = svgEl("text", { x: m.l - 6, y: y(t) + 4, "text-anchor": "end", class: "axis" });
      tx.textContent = tickText(t);
      svg.appendChild(tx);
    }
    // x labels: first and last date (+ middle when there's room)
    const xl = [pts[0].date, pts[pts.length - 1].date];
    if (pw > 300 && pts.length > 2) xl.splice(1, 0, new Date((t0 + t1) / 2));
    const seen = new Set();
    xl.forEach((d, k) => {
      const label = shortDate(d);
      if (seen.has(label)) return; seen.add(label);
      const anchor = k === 0 ? "start" : k === xl.length - 1 ? "end" : "middle";
      const tx = svgEl("text", { x: k === 0 ? m.l : k === xl.length - 1 ? W - m.r : x(d), y: H - 6, "text-anchor": anchor, class: "axis" });
      tx.textContent = label;
      svg.appendChild(tx);
    });

    const crosshair = svgEl("line", { y1: m.t, y2: m.t + ph, stroke: INK.muted, "stroke-width": 1, visibility: "hidden" });
    svg.appendChild(crosshair);
    if (pts.length > 1) {
      svg.appendChild(svgEl("polyline", {
        points: pts.map((p) => `${x(p.date)},${y(p.value)}`).join(" "),
        fill: "none", stroke: opts.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round",
      }));
    }
    const showDots = pts.length <= 40;
    pts.forEach((p, i) => {
      if (showDots || i === pts.length - 1) {
        svg.appendChild(svgEl("circle", { cx: x(p.date), cy: y(p.value), r: 4, fill: opts.color, stroke: INK.surface, "stroke-width": 2 }));
      }
    });
    const last = pts[pts.length - 1];
    const endLabel = svgEl("text", { x: x(last.date) - 8, y: Math.max(12, y(last.value) - 12), "text-anchor": "end", class: "value" });
    endLabel.textContent = opts.format(last.value);
    svg.appendChild(endLabel);
    const focus = svgEl("circle", { r: 5, fill: opts.color, stroke: INK.surface, "stroke-width": 2, visibility: "hidden" });
    svg.appendChild(focus);

    const hit = svgEl("rect", { x: 0, y: 0, width: W, height: H, fill: "transparent" });
    svg.appendChild(hit);
    const onPoint = (e) => {
      const rect = svg.getBoundingClientRect();
      const px = e.clientX - rect.left;
      let best = pts[0];
      for (const p of pts) if (Math.abs(x(p.date) - px) < Math.abs(x(best.date) - px)) best = p;
      const cx = x(best.date), cy = y(best.value);
      crosshair.setAttribute("x1", cx); crosshair.setAttribute("x2", cx); crosshair.setAttribute("visibility", "visible");
      focus.setAttribute("cx", cx); focus.setAttribute("cy", cy); focus.setAttribute("visibility", "visible");
      showTip(rect.left + cx, rect.top + cy, fmt(best.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
        [{ name: opts.seriesName || "Value", value: opts.format(best.value), color: opts.color }]);
    };
    hit.addEventListener("pointermove", onPoint);
    hit.addEventListener("pointerdown", onPoint);
    svg.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      hideTip(); crosshair.setAttribute("visibility", "hidden"); focus.setAttribute("visibility", "hidden");
    });

    el.appendChild(svg);
    el.appendChild(tableView(["Date", opts.seriesName || "Value"],
      pts.map((p) => [shortDate(p.date) + ", " + p.date.getFullYear(), opts.format(p.value)]).reverse()));
  };
  el._draw = draw;
  charts.add(el);
  draw();
}

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => charts.forEach((el) => el.offsetParent && el._draw()), 150);
});
