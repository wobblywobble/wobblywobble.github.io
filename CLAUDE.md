# wobblywobble.github.io — notes for Claude

## About the owner
- The owner does not code. Claude makes every change itself: edit, commit, push, and apply
  Supabase changes through the Management API. Never ask the owner to run commands, SQL or
  dashboard steps if Claude can do it. Explain things in plain, non-technical language.
- The site is used mostly on a phone: check layouts at phone size.

## Hosting
- GitHub Pages, "deploy from branch": every push to `main` goes live at
  https://wobblywobble.github.io within a few minutes. No build step, no workflow file.
- `.nojekyll` makes Pages serve files as-is.
- Check deploys with `gh run list -R wobblywobble/wobblywobble.github.io`. Don't push again
  while a deploy is still running: overlapping deploys have failed before.
- The live site itself can't be fetched from the cloud session (github.io is not on the
  network allowlist), so check deploy status through `gh` instead.

## Supabase
- Project ref: `mxoyethwsgciwufbvdrb` (https://mxoyethwsgciwufbvdrb.supabase.co).
- `config.js` holds the URL and the public **anon** key (safe in the browser). Never put the
  service_role / secret key in the repo.
- Management API: `https://api.supabase.com/v1/projects/mxoyethwsgciwufbvdrb/...`. The cloud
  environment "wobblywobble.github.io" injects the owner's access token; send
  `Authorization: Bearer proxy-injected` and the proxy replaces it.
  - Run SQL: `POST /database/query` with `{"query": "..."}`
  - Auth settings: `GET`/`PATCH /config/auth`
- Auth: email + password. **New sign-ups are disabled** (`disable_signup: true`); there is
  exactly one account, the owner's. Site URL and redirect allow-list are set to
  https://wobblywobble.github.io.
- Keep `supabase/*.sql` in step with anything applied to the database.
- Edge Function `fitness-sync` (`supabase/functions/fitness-sync/index.ts`, `verify_jwt = false`
  in `supabase/config.toml`; it checks callers itself). Deploy with:
  `npx -y supabase@latest functions deploy fitness-sync --remote=mxoyethwsgciwufbvdrb --use-api --yes`
  with SUPABASE_ACCESS_TOKEN set to a dummy value of the form `sbp_` + 40 zeros (the proxy injects
  the real one; the owner has asked Claude to make Supabase
  changes itself).
  - Website calls it with the signed-in user's JWT (`db.functions.invoke`): actions `status`,
    `save_garmin`, `save_oura_app`, `oura_callback`, `sync`, `disconnect`.
  - pg_cron job `fitness-sync-hourly` (minute 17) calls it via pg_net with header
    `x-cron-secret` = Vault secret `fitness_cron_secret` = function secret `CRON_SECRET`.
  - Garmin: Personal API (https://developer.garmin.com/gc-developer-program/personal/). Key →
    POST `personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`
    with `Authorization: ApiKey <key>` → 24h access token (Bearer). Uses
    `/usersummary-service/stats/steps/daily/{start}/{end}` (max 28 days) and
    `/activitylist-service/activities/search/activities?startDate&endDate&limit&start`.
    Garmin types map: *run* → running, pilates, strength → weightlifting, hiit/crossfit → crossfit,
    else other.
  - Oura: OAuth2 (personal tokens were retired Dec 2025). Owner registers an app at
    cloud.ouraring.com/oauth/applications with redirect https://wobblywobble.github.io/fitness/,
    scopes daily + personal. Refresh tokens are stored and rotated. Endpoints
    `/v2/usercollection/daily_sleep`, `daily_readiness`, `sleep` (long_sleep periods).
  - Keys/tokens live in `public.integrations` (RLS on, no policies, no grants: service role only).

## Fitness tracker (`/fitness/`)
- Plain HTML/CSS/JS, no build step. Loads `../config.js` and supabase-js v2 from jsDelivr.
  Scripts, in load order: `common.js` (db client, TYPES + colors, date/unit helpers),
  `charts.js` (hand-built SVG stacked-column and line charts with tap tooltips and a
  "Show as table" view), `exercises.js` (preset exercise list, exercise rows with "last time"
  hint, pull-up tally), `log.js`, `progress.js`, `weight.js`, `records.js`, `recovery.js`, `connect.js`,
  `main.js` (sign-in + tabs).
- Tabs: **Week** (`log`: goal rings for steps / workouts / minutes / running, pull-ups card
  (all-time / this week / best day), log a workout with optional exercises (sets × reps @ weight),
  Monday–Sunday week view), **Progress** (headline numbers incl. step totals + all-time step
  tally; workouts / minutes / steps / running distance per week), **Records** (per exercise:
  max weight, estimated 1-rep max (Epley, sets of 10 reps or fewer), heaviest weight per rep range
  1–3 / 4–6 / 7–10 / 11+, most reps in a set, total reps for bodyweight moves, recent sessions;
  search + sort), **Recovery** (Oura sleep per
  night + readiness), **Weight**, and **Connections** (`connect`: link Garmin and Oura).
- Tables (see `supabase/*.sql`), all with row-level security (owner only; signed-out
  visitors have no access):
  - `workouts`: workout_date, type (running | pilates | weightlifting | crossfit | other),
    duration_min, distance + distance_unit (running only), notes, source (manual | garmin),
    external_id (Garmin activityId; unique per user + source).
  - `daily_steps` (Garmin) and `daily_recovery` (Oura: sleep_seconds, sleep_score,
    readiness_score…): written only by the sync function, read-only for the owner.
    `total_steps()` returns the all-time step tally.
  - `exercise_sets`: workout_id (cascade delete), performed_on, exercise (preset or custom name),
    sets, reps, weight + weight_unit (null = bodyweight). Pull-ups = sets × reps where
    lower(exercise) = 'pull-up'; `total_pullups()` returns the all-time tally.
  - `body_weights`: measured_on, weight, unit (lb | kg); one entry per day
    (unique user_id + measured_on, saved with upsert).
  - `user_goals`: one row per person: workouts_per_week, minutes_per_week, run_distance + run_unit,
    steps_per_day.
- Units are stored as entered and converted for display; the preferred distance and weight
  units are remembered in the browser (localStorage).
- Look: dark theme modeled on the "Pulse" fitness template (Codia): bg #101211, cards #1a1d1c,
  accents orange #ff7844 / teal #4fcfbb / sage #bbc891, fonts Barlow Condensed (numbers) + DM Sans.
  Sidebar on desktop (>=900px), bottom tab bar on phones. Weekly goal rings on the first tab
  (goals in table `user_goals`).
- Chart colors for workout types are a colorblind-checked set for the dark surface
  (`TYPES` in common.js); text never uses series colors.
- Can be added to the phone's home screen (manifest + icons in `fitness/`).
- Test at phone size by stubbing the supabase-js CDN script in Playwright (the cloud session
  can't reach the Supabase project URL directly).
- Ideas not built yet: edit a workout, per-exercise history charts and personal records.

## Goal weeks and raising goals (`fitness/goalweeks.js`)
- `goal_history` table (supabase/goal_history.sql): every goals save inserts a row with `effective_from` = Monday of that week, so past weeks are judged against the goals in effect then.
- A week is "complete" when workouts, minutes, running and (if any step data exists) steps × 7 all meet that week's goals. The current week counts toward the streak only once complete.
- Every 4-week streak milestone (4, 8, 12…) shows the "raise your goals" dialog once, suggesting ~10% higher goals. `user_goals.goal_prompt_week` records the last milestone week already prompted so it isn't shown twice.

## Per-set logging and premade workouts (`fitness/exercises.js`)
- Each exercise in the log form has 6 set boxes (reps + weight each, one lb/kg choice per exercise).
  Each filled box is saved as its own `exercise_sets` row with `sets = 1` and `set_number` 1–6.
  Exercises with no boxes filled aren't saved. Older rows (before Dec 2026) use `sets` > 1 with one row per exercise.
- `setsSummary(rows)` merges identical neighbouring sets for display ("2 × 8 @ 95 lb, 1 × 6 @ 105 lb");
  used in the week list, the "Last time" hint and Records → Recent sessions. Pull-up totals still use sets × reps.
- "Quick start" buttons (Push day / Pull day / Leg day, `PREMADE_WORKOUTS`) switch the type to weight
  lifting, fill in 6 exercises each and put the day name in Notes.

## Goals tab (`fitness/goals.js`) and yearly goals
- Tables `yearly_goals` (year, kind = steps | run_distance | count, title, target, unit, sort) and
  `goal_entries` (hand-logged items for `count` goals, e.g. one row per book; note = book title).
  See `supabase/yearly_goals.sql`. Owner-only RLS.
- 2027 goals created Dec 31, 2026: Walk 5 million steps, Run 1,300 miles, Read 24 books.
- Progress: steps = sum of `daily_steps` in the year; run_distance = sum of running workouts (converted
  to the goal's mi/km); count = sum of entries. Each card shows %, a bar with an on-pace marker,
  ahead/behind, and what's needed per day (steps) or per week. New / edit / delete goals in a dialog;
  year switcher; opens on this year, or the next year that has goals.
- The Week tab's yearly step card (`loadYearSteps` in log.js) reads the `steps` goal from
  `yearly_goals` (this year, else next year). `user_goals.steps_per_year` / `steps_goal_year` are no
  longer used.

## Miles run counter (`loadMiles` in `fitness/log.js`)
- Week tab card: total distance of all running workouts (manual + Garmin) all time, this year, this month
  and longest run, converted to the preferred distance unit (labelled "Miles run" for mi).
