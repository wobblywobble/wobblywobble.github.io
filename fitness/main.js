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
$("signout-mobile").addEventListener("click", () => db.auth.signOut());

let currentTab = localStorage.getItem("tab") || "log";
if (!["log", "goals", "progress", "records", "recovery", "weight", "connect"].includes(currentTab)) currentTab = "log";

const PAGES = {
  log:      { title: "Your weekly momentum.", sub: "Keep showing up. Your future self will thank you." },
  goals:    { title: "Your goals.",           sub: "The big targets for the year, and how you're tracking." },
  progress: { title: "Progress over time.",   sub: "Every week adds up. Here's how yours are stacking." },
  weight:   { title: "Weight trend.",         sub: "One number a day; the line tells the story." },
  records:  { title: "Personal records.",     sub: "Your best lifts and rep ranges for every exercise." },
  recovery: { title: "Rest & recovery.",      sub: "Sleep and readiness from your Oura ring." },
  connect:  { title: "Connections.",          sub: "Bring in data from your Garmin and Oura automatically." },
};

function showTab(name) {
  currentTab = name;
  localStorage.setItem("tab", name);
  document.querySelectorAll("[role=tab][data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $("page-title").textContent = PAGES[name].title;
  $("page-sub").textContent = PAGES[name].sub;
  window.scrollTo(0, 0);
  for (const t of Object.keys(PAGES)) $("tab-" + t).hidden = t !== name;
  if (name === "log") loadWeek();
  if (name === "goals") loadGoalsTab();
  if (name === "progress") stale.progress ? loadProgress() : redrawVisibleCharts();
  if (name === "weight") stale.weight ? loadWeights() : redrawVisibleCharts();
  if (name === "records") stale.records ? loadRecords() : renderRecords();
  if (name === "recovery") stale.recovery ? loadRecovery() : redrawVisibleCharts();
  if (name === "connect") loadConnections();
}

document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

function redrawVisibleCharts() { charts.forEach((el) => el.offsetParent && el._draw()); }

let signedInBefore = false;
db.auth.onAuthStateChange((_event, session) => {
  $("loading").hidden = true;
  const signedIn = !!session;
  $("auth").hidden = signedIn;
  $("app").hidden = !signedIn;
  $("signout").hidden = !signedIn;
  if (signedIn && !signedInBefore) {
    stale.progress = stale.weight = stale.recovery = stale.records = stale.goals = true;
    $("today-label").textContent = fmt(new Date(), { weekday: "long", month: "long", day: "numeric" });
    loadStreak();
    // Goals first (the rings need them), then let layout settle so charts can measure their width.
    loadMyExercises();
    loadGoals().finally(() => setTimeout(async () => { if (!(await finishOuraSignIn())) showTab(currentTab); }, 0));
  }
  signedInBefore = signedIn;
});
