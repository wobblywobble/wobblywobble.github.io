// Sign-in and switching between tabs.
async function showAuthMessage(text, isError) {
  $("auth-msg").textContent = text;
  $("auth-msg").classList.toggle("error", !!isError);
}

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthMessage("Signing in…");
  const { error } = await db.auth.signInWithPassword({ email: $("email").value, password: $("password").value });
  if (error) showAuthMessage(error.message, true);
});

$("signout").addEventListener("click", () => db.auth.signOut());

let currentTab = localStorage.getItem("tab") || "log";

function showTab(name) {
  currentTab = name;
  localStorage.setItem("tab", name);
  document.querySelectorAll(".tabs [role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  for (const t of ["log", "progress", "weight"]) $("tab-" + t).hidden = t !== name;
  if (name === "log") loadWeek();
  if (name === "progress") stale.progress ? loadProgress() : redrawVisibleCharts();
  if (name === "weight") stale.weight ? loadWeights() : redrawVisibleCharts();
}

document.querySelectorAll(".tabs [role=tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

function redrawVisibleCharts() { charts.forEach((el) => el.offsetParent && el._draw()); }

let signedInBefore = false;
db.auth.onAuthStateChange((_event, session) => {
  $("loading").hidden = true;
  const signedIn = !!session;
  $("auth").hidden = signedIn;
  $("app").hidden = !signedIn;
  $("signout").hidden = !signedIn;
  if (signedIn && !signedInBefore) {
    stale.progress = stale.weight = true;
    // Let the page finish its first layout so charts can measure their width.
    setTimeout(() => showTab(currentTab), 0);
  }
  signedInBefore = signedIn;
});
