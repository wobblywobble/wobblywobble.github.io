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

## Fitness tracker (`/fitness/`)
- Plain HTML/CSS/JS, no build step. Loads `../config.js` and supabase-js v2 from jsDelivr.
  Scripts, in load order: `common.js` (db client, TYPES + colors, date/unit helpers),
  `charts.js` (hand-built SVG stacked-column and line charts with tap tooltips and a
  "Show as table" view), `log.js`, `progress.js`, `weight.js`, `main.js` (sign-in + tabs).
- Three tabs: **Log** (add workouts, Monday–Sunday week view), **Progress** (headline
  numbers + workouts / minutes / running distance per week over 12 weeks, 6 months or 1 year),
  **Weight** (log body weight, line chart over time, entries list).
- Tables (see `supabase/*.sql`), all with row-level security (owner only; signed-out
  visitors have no access):
  - `workouts`: workout_date, type (running | pilates | weightlifting | crossfit),
    duration_min, distance + distance_unit (running only), notes.
  - `body_weights`: measured_on, weight, unit (lb | kg); one entry per day
    (unique user_id + measured_on, saved with upsert).
  - `user_goals`: one row per person: workouts_per_week, minutes_per_week, run_distance + run_unit.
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
- Ideas not built yet: edit a workout, weekly goals, lift history and personal records.
