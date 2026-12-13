const statusEl = document.getElementById("db-status");

if (!window.SUPABASE_ANON_KEY) {
  statusEl.textContent = "not configured yet";
} else {
  // Shared database client for the rest of the site to use: window.db
  window.db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);

  // Quick check that Supabase is reachable with this key.
  fetch(window.SUPABASE_URL + "/auth/v1/health", {
    headers: { apikey: window.SUPABASE_ANON_KEY },
  })
    .then((res) => { statusEl.textContent = res.ok ? "connected ✅" : "error (" + res.status + ")"; })
    .catch(() => { statusEl.textContent = "could not reach database"; });
}
