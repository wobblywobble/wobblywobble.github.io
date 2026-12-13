const statusEl = document.getElementById("db-status");

if (!window.SUPABASE_ANON_KEY) {
  statusEl.textContent = "not configured yet";
} else {
  window.db = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  statusEl.textContent = "ready";
}
