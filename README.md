# Tekalahh

Daily Malaysian trivia: 7 prompts, 25 seconds each, rarer valid answers score more.
Vite + React app. Questions and answers live in Supabase; the game reads the JSON files the admin publishes to Supabase Storage.

## Run
    npm install
    npm run dev

## Data (Wikipedia)
    python3 scripts/build_data.py              # rebuild every prompt (~30-40 min cold, Wikipedia rate-limits)
    python3 scripts/build_data.py pulau kuih   # rebuild some prompts

- Prompts are defined in `PROMPTS` in `scripts/build_data.py` (Wikipedia categories + words to ignore when matching).
- Answers come from category members. Aliases come from redirects and the Malay/English interlanguage title.
- Rarity is a proxy: 60-day Wikipedia pageviews. Most viewed 15% = Basi (10), then Biasa (30), Boleh Tahan (60), Jarang (85), least viewed ~3% = Satu dalam Sejuta (100).
- Builders write untouched output to `scripts/base/<id>.json`. Load it into Supabase with `node scripts/db_sync.mjs --base <id>` (see below). API responses are cached in `scripts/.cache` (gitignored).
- `norm()`/`keyify()` exist in both the Python builder and `src/lib/match.js` — change them together.

## Content in Supabase

Source of truth: tables `prompts`, `answers`, `schedule` (`supabase/migrations/20261211000000_content.sql`). Every change is kept in `revisions` (who, when, before, after).

- **What players get:** `index.json` + `p/<id>.json` in the public Storage bucket `data`, built by `src/lib/publish.js` (tier shape, 30-answer minimum, schedule) and cached ~1 min. The game falls back to the copy in `public/data` if Storage can't be reached, so refresh that now and then: `node scripts/db_sync.mjs --snapshot`, then commit.
- **Security:** players (anon) can't touch the tables at all. Signed-in users only get through RLS if they are in `public.admins`. No deletes: removing is `deleted = true` / `hidden = true`, so everything can be undone. Storage writes: admins only, only `index.json` and `p/<id>.json`, JSON only.
- **Scripts (your laptop only):** `scripts/db_sync.mjs` uses `SUPABASE_SERVICE_ROLE_KEY` from `.env.local`. Never put that key in a `VITE_` variable or in Vercel.
  - `--base <id...>` / `--base --all`: after a builder rewrote `scripts/base/<id>.json`. Adds new answers and refreshes untouched ones; anything edited, added or removed in the admin is left alone. A new prompt is added whole (joins the schedule in 2 days).
  - `--add <file.json>`: bulk additions, `{"<id>": {"add": [{"n": "...", "a": ["alias"], "f": "fact"}], "alias": {"<answer name>": ["..."]}}}`. Skips any spelling another answer already has.
  - `--publish`: rebuild and upload every file (after `--base` / `--add`, or if something looks out of date).
  - `--check`: what the database would publish vs `public/data`. `--dry` on any command shows without writing.
- `scripts/overrides.py`, `scripts/overrides.json`, `merge_additions.py` and `since.json` are the old pipeline, kept only as the record the import came from.

### One-time setup (production)
1. SQL editor: run `supabase/migrations/20261211000000_content.sql`.
2. Authentication → Sign In / Providers: turn **off** "Allow new users to sign up" (only people you add can sign in).
3. Admin login: `node scripts/db_sync.mjs --admin` makes the shared account `admin@tekalahh.app` with the password in `ADMIN_PASSWORD` (`.env.local`, 20+ chars). /admin then asks only for that password. To change it: edit `.env.local`, run `--admin` again. Personal accounts later: Authentication → Users → Add user (auto-confirm), then
   `insert into public.admins (user_id, name) select id, 'Name' from auth.users where email = 'them@example.com';` and they use "Masuk dengan emel".
4. `.env.local`: add `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API Keys → secret key). Then `node scripts/db_sync.mjs --import`, `--check` (should report only `lagu-siti / Zheng Fu: keys changed`: an empty spelling dropped), `--publish`.
5. Vercel env: remove `ADMIN_PASSWORD` and `GITHUB_TOKEN` (no longer used there: the password lives only in `.env.local` and Supabase; revoke that GitHub token). Keep `REVIEW_SECRET`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
6. Redeploy the edge function so the AI review reads the published files: `supabase functions deploy review-guesses --project-ref imdvfnbfuwptluvwwvfo --no-verify-jwt`

## Admin (review and fix answers)
https://tekalahh.com/admin (or `npm run dev` → /admin, same database). Enter the admin password (or "Masuk dengan emel" for a personal account).

- Every save goes to the database at once, then that question's file and `index.json` are rebuilt and uploaded: live for players in about a minute, no commit, no deploy. If an upload fails the top bar shows "belum terbit: Terbit" to retry.
- **New questions:** "+ Soalan baru" in the Soalan tab. Add answers one by one ("+ Tambah") or "Tampal senarai": one per line, most common first, `Name | other spelling, other spelling` for extra spellings. It joins the daily schedule once it has 30 answers, at the earliest 2 days after it was made (so past and current days never change).
- **Tiers:** "Auto" ranks the answer with the rest (one 100, ~5% at 10, then 15/45/40% at 30/60/85). Picking a tier pins it exactly (shown as `60•`).
- **Today's questions are locked** for removing answers, renaming and changing tiers (players already played them). Adding answers, spellings and facts still works. This lock is in the page, not the database.
- **Sejarah** under each question: who changed what, with Undo. Two people can edit at the same time; the last save to the same answer wins, and the earlier version stays in the history.
- Browse every prompt, filter answers, type a guess to see what it matches, preview the next 14 days and pin slots in Jadual.
- Prompts with fewer than 30 answers (`MIN_ANSWERS` in `src/lib/publish.js`) are left out of the daily list but still published.
- Per-state variants ("pulau-sabah") are built only for the ids in `KEEP_VARIANTS` in `scripts/build_data.py`.
- **Daily set** (`promptsForDay` in `src/lib/game.js`, since 2026-12-16): one set of 7 a day, the same for Naik and Turun (days 1-12, 13-24 Dec, had a separate 7 each, kept in `LEGACY` exactly as played; Arkib reads the same). Each empty slot takes the question used longest ago, so a question comes back only after the others (about every 15 days). Questions in one family (`lagu-*`, `stesen*`) or one `RELATED` group (`src/lib/categories.js`: kuih/manis, artis/penyanyi, ...) are never on the same day and stay `RELATED_GAP` (3) days apart; at most `MAX_PER_CAT` of one category a day. These only bend when nothing else fits.
- **Fixed days:** every publish (admin, `db_sync.mjs --publish`, AI auto-accept) first works out every day up to tomorrow from the `index.json` players have now and saves it as a full row in `schedule`, then uploads the new `index.json`. So adding, removing or editing questions can only change days from the day after tomorrow. A deleted question on a fixed day is swapped for another.

## AI review of wrong guesses

Every 2 hours the `review-guesses` edge function takes new wrong guesses from `answer_log` and asks Gemini (free tier), one call per prompt (up to 40 guesses each), whether each one is a missing answer, a different spelling of an answer we already have, or wrong. Its suggestions show up in admin under **Cadangan AI**. Nothing goes live unless you click Terima (which saves the answer or spelling like any admin edit, and publishes it), except auto-accept below.

**Auto-accept** (`supabase/functions/review-guesses/auto.ts`, since 2026-12-13): after each run, a suggestion is applied and published by itself only if the AI said yakin, 2+ different players typed that guess (counted live), the question is not politik, and (for a new answer) it goes in with tier Auto and no fact. Everything else waits in Cadangan AI. Auto-accepted ones are listed at the bottom of that tab and show as "AI" in each question's Sejarah, where Undo works. At most 30 per run. Needs `supabase/migrations/20261213010000_ai_auto_accept.sql`.

- Each guess is reviewed only once (`unique (prompt_id, guess)`), and at most `REVIEW_MAX_GUESSES` (default 150) go to Gemini per run. That keeps you inside the free-tier limits, because anyone can log junk guesses.
- Models are tried in order (`REVIEW_MODELS`, default `gemini-3.8-flash,gemini-3.5-flash-lite,gemini-2.5-flash-lite`). Free-tier Flash models often answer 503 "high demand", and the next one is used instead. The run summary lists any skips under `notes`.
- Free tier: Google may use the prompts to improve its products. They contain only anonymous guesses and the public answer list.
- Guesses the AI marks invalid are rejected automatically. The latest 100 are listed at the bottom of the tab in case it got one wrong.
- The table and its queue are readable only by service_role. Only the function holds the Gemini key, and the function is closed unless the caller sends `REVIEW_SECRET`. Your browser never sees either: the dev server (or `api/admin/review.js` on Vercel, after checking you are a signed-in admin) adds the secret.

One-off setup (project `imdvfnbfuwptluvwwvfo`):

1. In the SQL editor, run `supabase/migrations/20261209000000_answer_suggestion.sql`.
2. Make a secret: `openssl rand -hex 32`.
3. In the dashboard, go to Edge Functions → Secrets and add `GEMINI_API_KEY` (from aistudio.google.com) and `REVIEW_SECRET`. Optional: `REVIEW_MODELS`, `REVIEW_MAX_GUESSES`.
4. Deploy from the repo root: `supabase functions deploy review-guesses --project-ref imdvfnbfuwptluvwwvfo --no-verify-jwt`
5. Add `REVIEW_SECRET=<same secret>` to `.env.local`. It is gitignored. Never give it a `VITE_` prefix, or it would be bundled into the site.
6. Schedule it. Enable the `pg_cron` and `pg_net` extensions under Database → Extensions, then run this in the SQL editor with your secret pasted in. Keep this SQL out of git.

        select vault.create_secret('<REVIEW_SECRET>', 'review_secret');
        select cron.schedule('tekalahh-review-guesses', '0 */2 * * *',  -- every 2 hours
          $$ select net.http_post(
               url := 'https://imdvfnbfuwptluvwwvfo.supabase.co/functions/v1/review-guesses',
               headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-review-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'review_secret')),
               body := '{"action":"run"}'::jsonb,
               timeout_milliseconds := 150000) $$);

7. Test it: `npm run dev`, open /admin → Cadangan AI → Semak sekarang. Run logs are under Edge Functions → review-guesses → Logs. To stop it: `select cron.unschedule('tekalahh-review-guesses');`

## Game rules in code
- `src/lib/game.js`: day number (Malaysia time, day 1 = 13 Dec 2026, reset from 8 Dec), daily prompt schedule (seeded, all prompts used before repeats), tiers, share text, localStorage.
- `src/lib/match.js`: typo-tolerant matching. Ties go to the more common answer.
- Refreshing mid-question counts that question as a miss.

## Known limits (v1)
- Answers are shipped to the client, so anyone can read them in devtools.
- Pageviews ≠ what Malaysians actually think of first. Plan: switch to player-answer counts (Supabase) once there are players.
- Only topics Wikipedia covers well. Slang, peribahasa, local brands etc. need hand-made lists.
