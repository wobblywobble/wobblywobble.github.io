// fitness-sync: imports Garmin workouts + daily steps and Oura sleep + readiness.
//
// Called two ways:
//  - by the website (signed-in user, Authorization: Bearer <user JWT>) to connect,
//    check status, disconnect or sync now;
//  - by the hourly schedule (header x-cron-secret) to sync everyone who is connected.
// Keys and tokens live in public.integrations, which only this function (service role) can read.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const ALLOWED_ORIGINS = ["https://wobblywobble.github.io"];

const GARMIN = "https://personal.connectapi.garmin.com";
const OURA_API = "https://api.ouraring.com";
const OURA_AUTH = "https://cloud.ouraring.com/oauth/authorize";
const UA = "wobblywobble-fitness-tracker/1.0";

const db: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// ---------- small helpers ----------
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * DAY));
const addDaysISO = (s: string, n: number) => iso(new Date(Date.parse(s + "T00:00:00Z") + n * DAY));

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });
}

async function fetchJSON(url: string, init: RequestInit, what: string) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${text.slice(0, 200)}`);
  try { return JSON.parse(text); } catch { return text; }
}

type Integration = {
  user_id: string; provider: "garmin" | "oura";
  api_key: string | null; client_id: string | null; client_secret: string | null;
  oauth_state: string | null; access_token: string | null; refresh_token: string | null;
  token_expires: string | null; status: string; last_sync_at: string | null; last_error: string | null;
};

async function saveIntegration(row: Partial<Integration> & { user_id: string; provider: string }) {
  const { error } = await db.from("integrations").upsert(row, { onConflict: "user_id,provider" });
  if (error) throw new Error(error.message);
}

// ---------- Garmin ----------
async function garminToken(it: Integration): Promise<string> {
  if (it.access_token && it.token_expires && Date.parse(it.token_expires) > Date.now() + 10 * 60_000) return it.access_token;
  const res = await fetchJSON(`${GARMIN}/personalapitoken-service/personal-api/personal-api-key/token`,
    { method: "POST", headers: { Authorization: `ApiKey ${it.api_key}`, "User-Agent": UA } }, "Getting a Garmin access token");
  const token = typeof res === "string" ? res.trim()
    : res.access_token ?? res.accessToken ?? res.token ?? res.value;
  if (!token || typeof token !== "string") throw new Error("Garmin returned no access token");
  // Garmin access tokens last 24 hours; refresh a little early.
  const expires = typeof res === "object" && Number(res.expires_in) > 0
    ? new Date(Date.now() + Number(res.expires_in) * 1000)
    : new Date(Date.now() + 23 * 3600_000);
  it.access_token = token; it.token_expires = expires.toISOString();
  await saveIntegration({ user_id: it.user_id, provider: "garmin", access_token: token, token_expires: it.token_expires });
  return token;
}

function mapGarminType(typeKey: string): string {
  const k = (typeKey || "").toLowerCase();
  if (k.includes("run")) return "running";
  if (k.includes("pilates")) return "pilates";
  if (k.includes("strength")) return "weightlifting";
  if (k.includes("hiit") || k.includes("crossfit")) return "crossfit";
  return "other";
}

async function syncGarmin(it: Integration) {
  const token = await garminToken(it);
  const headers = { Authorization: `Bearer ${token}`, "User-Agent": UA, Accept: "application/json" };
  const first = !it.last_sync_at;
  const today = daysAgo(0);

  // Daily steps: up to 28 days per request.
  let from = first ? daysAgo(83) : daysAgo(3);
  const stepRows: Record<string, unknown>[] = [];
  while (from <= today) {
    const to = [addDaysISO(from, 27), today].sort()[0];
    const days = await fetchJSON(`${GARMIN}/usersummary-service/stats/steps/daily/${from}/${to}`, { headers }, "Reading Garmin steps");
    for (const d of Array.isArray(days) ? days : []) {
      if (!d.calendarDate) continue;
      stepRows.push({ user_id: it.user_id, day: d.calendarDate, steps: d.totalSteps ?? 0,
        distance_m: d.totalDistance ?? null, step_goal: d.stepGoal ?? null, source: "garmin", updated_at: new Date().toISOString() });
    }
    from = addDaysISO(to, 1);
  }
  if (stepRows.length) {
    const { error } = await db.from("daily_steps").upsert(stepRows, { onConflict: "user_id,day" });
    if (error) throw new Error(error.message);
  }

  // Activities → workouts.
  const { data: goalRow } = await db.from("user_goals").select("run_unit").eq("user_id", it.user_id).maybeSingle();
  const unit = goalRow?.run_unit === "km" ? "km" : "mi";
  const startDate = first ? daysAgo(90) : daysAgo(7);
  const rows: Record<string, unknown>[] = [];
  for (let start = 0; start < 1000; start += 99) {
    const page = await fetchJSON(
      `${GARMIN}/activitylist-service/activities/search/activities?startDate=${startDate}&endDate=${today}&limit=99&start=${start}`,
      { headers }, "Reading Garmin activities");
    const list = Array.isArray(page) ? page : [];
    for (const a of list) {
      const type = mapGarminType(a.activityType?.typeKey);
      const meters = Number(a.distance) || 0;
      rows.push({
        user_id: it.user_id, source: "garmin", external_id: String(a.activityId),
        workout_date: String(a.startTimeLocal || "").slice(0, 10) || today,
        type,
        duration_min: a.duration ? Math.max(1, Math.round(a.duration / 60)) : null,
        distance: type === "running" && meters > 0 ? Math.round((unit === "km" ? meters / 1000 : meters / 1609.344) * 100) / 100 : null,
        distance_unit: type === "running" && meters > 0 ? unit : null,
        notes: a.activityName ? `${a.activityName} · from Garmin` : "From Garmin",
      });
    }
    if (list.length < 99) break;
  }
  if (rows.length) {
    const { error } = await db.from("workouts").upsert(rows, { onConflict: "user_id,source,external_id" });
    if (error) throw new Error(error.message);
  }
  return { steps_days: stepRows.length, workouts: rows.length };
}

// ---------- Oura ----------
async function ouraToken(it: Integration): Promise<string> {
  if (it.access_token && it.token_expires && Date.parse(it.token_expires) > Date.now() + 10 * 60_000) return it.access_token;
  if (!it.refresh_token) throw new Error("Oura isn't connected yet");
  const tokens = await fetchJSON(`${OURA_API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: it.refresh_token,
      client_id: it.client_id ?? "", client_secret: it.client_secret ?? "" }),
  }, "Refreshing the Oura connection");
  await storeOuraTokens(it, tokens);
  return it.access_token!;
}

async function storeOuraTokens(it: Integration, t: Record<string, unknown>) {
  it.access_token = String(t.access_token);
  if (t.refresh_token) it.refresh_token = String(t.refresh_token); // refresh tokens can rotate: always keep the newest
  it.token_expires = new Date(Date.now() + (Number(t.expires_in) || 86_400) * 1000).toISOString();
  await saveIntegration({ user_id: it.user_id, provider: "oura", access_token: it.access_token,
    refresh_token: it.refresh_token, token_expires: it.token_expires });
}

async function ouraList(path: string, token: string, start: string, end: string) {
  const out: any[] = [];
  let next: string | null = null;
  do {
    const q = new URLSearchParams({ start_date: start, end_date: end });
    if (next) q.set("next_token", next);
    const page = await fetchJSON(`${OURA_API}/v2/usercollection/${path}?${q}`,
      { headers: { Authorization: `Bearer ${token}`, "User-Agent": UA } }, `Reading Oura ${path.replace("_", " ")}`);
    out.push(...(page.data ?? []));
    next = page.next_token ?? null;
  } while (next);
  return out;
}

async function syncOura(it: Integration) {
  const token = await ouraToken(it);
  const start = it.last_sync_at ? daysAgo(7) : daysAgo(90);
  const end = addDaysISO(daysAgo(0), 1); // Oura's end date is exclusive
  const [dailySleep, readiness, periods] = await Promise.all([
    ouraList("daily_sleep", token, start, end),
    ouraList("daily_readiness", token, start, end),
    ouraList("sleep", token, start, end),
  ]);
  const byDay: Record<string, Record<string, unknown>> = {};
  const row = (day: string) => (byDay[day] ??= { user_id: it.user_id, day, source: "oura", updated_at: new Date().toISOString() });
  for (const s of dailySleep) if (s.day) row(s.day).sleep_score = s.score ?? null;
  for (const r of readiness) if (r.day) row(r.day).readiness_score = r.score ?? null;
  // Main night's sleep: sum the "long_sleep" periods for each day.
  for (const p of periods) {
    if (!p.day || p.type !== "long_sleep") continue;
    const r = row(p.day);
    r.sleep_seconds = (Number(r.sleep_seconds) || 0) + (p.total_sleep_duration ?? 0);
    r.time_in_bed_s = (Number(r.time_in_bed_s) || 0) + (p.time_in_bed ?? 0);
    if (p.efficiency != null) r.sleep_efficiency = p.efficiency;
  }
  const rows = Object.values(byDay);
  if (rows.length) {
    const { error } = await db.from("daily_recovery").upsert(rows, { onConflict: "user_id,day" });
    if (error) throw new Error(error.message);
  }
  return { nights: rows.length };
}

// ---------- sync runner ----------
async function syncOne(it: Integration) {
  if (it.provider === "garmin" && !it.api_key) return null;
  if (it.provider === "oura" && !it.refresh_token) return null;
  try {
    const result = it.provider === "garmin" ? await syncGarmin(it) : await syncOura(it);
    await saveIntegration({ user_id: it.user_id, provider: it.provider, status: "connected",
      last_sync_at: new Date().toISOString(), last_error: null });
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await saveIntegration({ user_id: it.user_id, provider: it.provider, status: "error", last_error: msg.slice(0, 500) });
    return { error: msg };
  }
}

async function integrationsFor(userId?: string): Promise<Integration[]> {
  let q = db.from("integrations").select("*");
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as Integration[];
}

async function statusFor(userId: string) {
  const list = await integrationsFor(userId);
  return list.map((i) => ({
    provider: i.provider, status: i.status, last_sync_at: i.last_sync_at, last_error: i.last_error,
    has_key: i.provider === "garmin" ? !!i.api_key : !!i.client_id,
    connected: i.provider === "garmin" ? !!i.api_key : !!i.refresh_token,
  }));
}

// ---------- HTTP entry point ----------
Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "POST only" }, 405, origin);

  // Hourly schedule: sync everyone.
  const cronHeader = req.headers.get("x-cron-secret");
  if (cronHeader) {
    if (!CRON_SECRET || cronHeader !== CRON_SECRET) return json({ error: "forbidden" }, 403);
    const results = [];
    for (const it of await integrationsFor()) results.push({ provider: it.provider, result: await syncOne(it) });
    return json({ ok: true, results });
  }

  // Website: must be the signed-in user.
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userErr } = await db.auth.getUser(jwt);
  if (userErr || !userData?.user) return json({ error: "Please sign in again." }, 401, origin);
  const userId = userData.user.id;

  let body: Record<string, string> = {};
  try { body = await req.json(); } catch { /* empty body */ }

  try {
    switch (body.action) {
      case "status":
        return json({ integrations: await statusFor(userId) }, 200, origin);

      case "save_garmin": {
        const key = (body.api_key ?? "").trim();
        if (key.length < 10) return json({ error: "That doesn't look like a Garmin API key." }, 400, origin);
        const it = { user_id: userId, provider: "garmin", api_key: key, access_token: null, token_expires: null,
          status: "pending", last_sync_at: null, last_error: null } as unknown as Integration;
        await garminToken(it); // checks the key works before saving it
        await saveIntegration({ ...it });
        const result = await syncOne((await integrationsFor(userId)).find((i) => i.provider === "garmin")!);
        return json({ result, integrations: await statusFor(userId) }, 200, origin);
      }

      case "save_oura_app": {
        const clientId = (body.client_id ?? "").trim(), secret = (body.client_secret ?? "").trim();
        const redirect = body.redirect_uri ?? "";
        if (!clientId || !secret) return json({ error: "Please paste both the Client ID and the Client Secret." }, 400, origin);
        if (!ALLOWED_ORIGINS.some((o) => redirect.startsWith(o))) return json({ error: "Bad redirect address." }, 400, origin);
        const state = crypto.randomUUID();
        await saveIntegration({ user_id: userId, provider: "oura", client_id: clientId, client_secret: secret,
          oauth_state: state, status: "pending", last_error: null });
        const url = `${OURA_AUTH}?` + new URLSearchParams({ client_id: clientId, redirect_uri: redirect,
          response_type: "code", scope: "daily personal", state });
        return json({ authorize_url: url }, 200, origin);
      }

      case "oura_callback": {
        const it = (await integrationsFor(userId)).find((i) => i.provider === "oura");
        if (!it || !it.oauth_state || it.oauth_state !== body.state) return json({ error: "The Oura sign-in didn't match. Please try connecting again." }, 400, origin);
        const tokens = await fetchJSON(`${OURA_API}/oauth/token`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
          body: new URLSearchParams({ grant_type: "authorization_code", code: body.code ?? "",
            redirect_uri: body.redirect_uri ?? "", client_id: it.client_id ?? "", client_secret: it.client_secret ?? "" }),
        }, "Connecting to Oura");
        await storeOuraTokens(it, tokens);
        await saveIntegration({ user_id: userId, provider: "oura", oauth_state: null });
        const result = await syncOne({ ...it, oauth_state: null });
        return json({ result, integrations: await statusFor(userId) }, 200, origin);
      }

      case "sync": {
        const results = [];
        for (const it of await integrationsFor(userId)) results.push({ provider: it.provider, result: await syncOne(it) });
        return json({ results, integrations: await statusFor(userId) }, 200, origin);
      }

      case "disconnect": {
        await db.from("integrations").delete().eq("user_id", userId).eq("provider", body.provider);
        return json({ integrations: await statusFor(userId) }, 200, origin);
      }

      default:
        return json({ error: "Unknown action" }, 400, origin);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500, origin);
  }
});
