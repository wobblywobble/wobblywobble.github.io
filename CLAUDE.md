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
- Plain HTML/CSS/JS: `fitness/index.html`, `fitness.css`, `fitness.js`; loads `../config.js`
  and supabase-js v2 from jsDelivr.
- Table `public.workouts` (see `supabase/workouts.sql`): workout_date, type
  (running | pilates | weightlifting | crossfit), duration_min, distance + distance_unit
  (running only), notes. Row-level security: users only see and change their own rows;
  signed-out visitors have no access.
- Weekly view is Monday to Sunday, using local dates (`YYYY-MM-DD` strings).
- Can be added to the phone's home screen (manifest + icons in `fitness/`).
- Ideas not built yet: edit a workout, weekly goals, lift history and personal records.
