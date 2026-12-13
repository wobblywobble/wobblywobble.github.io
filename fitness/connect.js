// "Connections": link Garmin and Oura. Keys go straight to the sync program and are
// stored where this page can't read them back.
// Must match the Redirect URI entered in the Oura app exactly.
const OURA_REDIRECT = "https://wobblywobble.github.io/fitness/";
$("oura-redirect").textContent = OURA_REDIRECT;

function connectMsg(text, isError) {
  const el = $("connect-msg");
  el.classList.toggle("error", !!isError);
  el.textContent = text;
}

function agoText(isoTime) {
  if (!isoTime) return "not yet";
  const mins = Math.round((Date.now() - Date.parse(isoTime)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
}

function renderConnections(list) {
  for (const provider of ["garmin", "oura"]) {
    const it = (list || []).find((i) => i.provider === provider);
    const connected = !!it?.connected;
    $(`${provider}-connected`).hidden = !connected;
    $(`${provider}-form`).hidden = connected;
    const status = $(`${provider}-status`);
    status.className = "status " + (!it ? "" : it.status === "error" ? "bad" : connected ? "good" : "");
    status.textContent = !it ? "Not connected" : it.status === "error" ? "Problem" : connected ? "Connected" : "Waiting for Oura sign-in";
    $(`${provider}-detail`).textContent = !it ? "" : it.status === "error"
      ? `Last sync failed: ${it.last_error || "unknown error"}`
      : `Last synced ${agoText(it.last_sync_at)}. Syncs automatically every hour.`;
  }
}

async function loadConnections() {
  stale.connect = false;
  try { renderConnections((await callSync({ action: "status" })).integrations); }
  catch (e) { connectMsg(e.message, true); }
}

function afterImport() { stale.progress = stale.recovery = true; loadStreak(); }

$("garmin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  connectMsg("Connecting to Garmin and importing your last 90 days… this can take a minute.");
  try {
    const res = await callSync({ action: "save_garmin", api_key: $("garmin-key").value });
    $("garmin-key").value = "";
    renderConnections(res.integrations);
    const r = res.result || {};
    connectMsg(r.error ? `Connected, but the first import had a problem: ${r.error}` :
      `Garmin connected ✅ Imported ${r.workouts ?? 0} workouts and ${r.steps_days ?? 0} days of steps.`, !!r.error);
    afterImport();
  } catch (err) { connectMsg(err.message, true); }
  btn.disabled = false;
});

$("oura-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  connectMsg("Opening Oura sign-in…");
  try {
    const res = await callSync({ action: "save_oura_app", client_id: $("oura-id").value, client_secret: $("oura-secret").value, redirect_uri: OURA_REDIRECT });
    location.href = res.authorize_url; // Oura sends you back here afterwards
  } catch (err) { connectMsg(err.message, true); btn.disabled = false; }
});

document.querySelectorAll("[data-sync]").forEach((b) => b.addEventListener("click", async () => {
  b.disabled = true; connectMsg("Syncing…");
  try {
    const res = await callSync({ action: "sync" });
    renderConnections(res.integrations);
    const errs = (res.results || []).filter((r) => r.result?.error);
    connectMsg(errs.length ? errs.map((r) => `${r.provider}: ${r.result.error}`).join(" · ") : "Synced ✅", !!errs.length);
    afterImport();
  } catch (err) { connectMsg(err.message, true); }
  b.disabled = false;
}));

document.querySelectorAll("[data-disconnect]").forEach((b) => b.addEventListener("click", async () => {
  const p = b.dataset.disconnect;
  if (!confirm(`Disconnect ${p === "garmin" ? "Garmin" : "Oura"}? Data already imported stays.`)) return;
  try { renderConnections((await callSync({ action: "disconnect", provider: p })).integrations); connectMsg("Disconnected."); }
  catch (err) { connectMsg(err.message, true); }
}));

// Coming back from the Oura sign-in page: finish connecting.
async function finishOuraSignIn() {
  const q = new URLSearchParams(location.search);
  if (!q.has("state") || !(q.has("code") || q.has("error"))) return false;
  history.replaceState(null, "", location.pathname);
  showTab("connect");
  if (q.has("error")) { connectMsg(`Oura sign-in was cancelled (${q.get("error")}).`, true); return true; }
  connectMsg("Finishing Oura connection and importing your last 90 days…");
  try {
    const res = await callSync({ action: "oura_callback", code: q.get("code"), state: q.get("state"), redirect_uri: OURA_REDIRECT });
    renderConnections(res.integrations);
    const r = res.result || {};
    connectMsg(r.error ? `Connected, but the first import had a problem: ${r.error}` : `Oura connected ✅ Imported ${r.nights ?? 0} nights.`, !!r.error);
    afterImport();
  } catch (err) { connectMsg(err.message, true); }
  return true;
}
