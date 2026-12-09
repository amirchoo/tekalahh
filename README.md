# Tekalahh

Daily Malaysian trivia: 7 prompts, 25 seconds each, rarer valid answers score more.
Static Vite + React app, no backend yet.

## Run
    npm install
    npm run dev

## Data (Wikipedia)
    python3 scripts/build_data.py              # rebuild every prompt (~30-40 min cold, Wikipedia rate-limits)
    python3 scripts/build_data.py pulau kuih   # rebuild some prompts

- Prompts are defined in `PROMPTS` in `scripts/build_data.py` (Wikipedia categories + words to ignore when matching).
- Answers come from category members. Aliases come from redirects and the Malay/English interlanguage title.
- Rarity is a proxy: 60-day Wikipedia pageviews. Most viewed 15% = Basi (10), then Biasa (30), Boleh Tahan (60), Jarang (85), least viewed ~3% = Satu dalam Sejuta (100).
- Builders write untouched output to `scripts/base/<id>.json`, then `scripts/overrides.py` applies your fixes from `scripts/overrides.json` and writes `public/data/index.json` + `public/data/p/<id>.json`. Never edit `public/data` by hand: it is regenerated. API responses are cached in `scripts/.cache` (gitignored).
- `norm()`/`keyify()` exist in both the Python builder and `src/lib/match.js` — change them together.

## Admin (review and fix answers)
Two ways in, same page:

- **Live:** https://tekalahh.vercel.app/admin, asks for `ADMIN_PASSWORD`. Each change is committed to `scripts/overrides.json` on `main` through the GitHub API (`api/admin/overrides.js`); Vercel rebuilds (the build runs `scripts/overrides.py` first, see `vercel.json`) and the fix is live in ~1–2 min. The page polls and shows "Live" when the deploy lands. Saves name the version they started from, so a stale page (another device saved since) gets a "reload" error instead of overwriting. **`git pull` before editing locally.**
- **Local:** `npm run dev`, then http://localhost:5173/admin. Saves to `scripts/overrides.json` and rebuilds `public/data` at once; commit and push to put it live.
- Vercel env (production, never in git): `ADMIN_PASSWORD` (20+ chars), `GITHUB_TOKEN` (fine-grained, this repo only, Contents read and write), `REVIEW_SECRET`. Input checks shared by both backends live in `scripts/adminRules.js`.
- Browse every prompt, filter answers, type a guess to see what it matches, change name / tier / aliases / fact, remove or add answers, edit the question text, preview the next 14 days. Every fix has an Undo.
- Prompts with fewer than 30 answers (`MIN_ANSWERS` in `scripts/overrides.py`) are left out of the daily list but still built; add answers in admin and they come back.
- Per-state variants ("pulau-sabah") are built only for the ids in `KEEP_VARIANTS` in `scripts/build_data.py`.
- Bulk answer additions: write a list like `scripts/additions_food.py`, then `python3 scripts/merge_additions.py <module>` and `python3 scripts/overrides.py`. Anything an existing answer already owns is skipped.
- Adding or removing whole prompts (including crossing the 30-answer line) reshuffles the future schedule; other answer fixes do not.

## AI review of wrong guesses

Every night the `review-guesses` edge function takes new wrong guesses from `answer_log` and asks Gemini (free tier), one call per prompt (up to 40 guesses each), whether each one is a missing answer, a different spelling of an answer we already have, or wrong. Its suggestions show up in admin under **Cadangan AI**. Nothing goes live unless you click Terima (which writes a normal fix to `overrides.json`; on the live admin that also deploys it).

- Each guess is reviewed only once (`unique (prompt_id, guess)`), and at most `REVIEW_MAX_GUESSES` (default 150) go to Gemini per night. That keeps you inside the free-tier limits, because anyone can log junk guesses.
- Models are tried in order (`REVIEW_MODELS`, default `gemini-3.8-flash,gemini-3.5-flash-lite,gemini-2.5-flash-lite`). Free-tier Flash models often answer 503 "high demand", and the next one is used instead. The run summary lists any skips under `notes`.
- Free tier: Google may use the prompts to improve its products. They contain only anonymous guesses and the public answer list.
- Guesses the AI marks invalid are rejected automatically. The latest 100 are listed at the bottom of the tab in case it got one wrong.
- The table and its queue are readable only by service_role. Only the function holds the Gemini key, and the function is closed unless the caller sends `REVIEW_SECRET`. Your browser never sees either: the dev server adds the secret.

One-off setup (project `imdvfnbfuwptluvwwvfo`):

1. In the SQL editor, run `supabase/migrations/20261209000000_answer_suggestion.sql`.
2. Make a secret: `openssl rand -hex 32`.
3. In the dashboard, go to Edge Functions → Secrets and add `GEMINI_API_KEY` (from aistudio.google.com) and `REVIEW_SECRET`. Optional: `REVIEW_MODELS`, `REVIEW_MAX_GUESSES`.
4. Deploy from the repo root: `supabase functions deploy review-guesses --project-ref imdvfnbfuwptluvwwvfo --no-verify-jwt`
5. Add `REVIEW_SECRET=<same secret>` to `.env.local`. It is gitignored. Never give it a `VITE_` prefix, or it would be bundled into the site.
6. Schedule it. Enable the `pg_cron` and `pg_net` extensions under Database → Extensions, then run this in the SQL editor with your secret pasted in. Keep this SQL out of git.

        select vault.create_secret('<REVIEW_SECRET>', 'review_secret');
        select cron.schedule('tekalahh-review-guesses', '30 16 * * *',  -- 00:30 MYT
          $$ select net.http_post(
               url := 'https://imdvfnbfuwptluvwwvfo.supabase.co/functions/v1/review-guesses',
               headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-review-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'review_secret')),
               body := '{"action":"run"}'::jsonb,
               timeout_milliseconds := 150000) $$);

7. Test it: `npm run dev`, open /admin → Cadangan AI → Semak sekarang. Run logs are under Edge Functions → review-guesses → Logs. To stop it: `select cron.unschedule('tekalahh-review-guesses');`

## Game rules in code
- `src/lib/game.js`: day number (Malaysia time, day 1 = 8 Dec 2026), daily prompt schedule (seeded, all prompts used before repeats), tiers, share text, localStorage.
- `src/lib/match.js`: typo-tolerant matching. Ties go to the more common answer.
- Refreshing mid-question counts that question as a miss.

## Known limits (v1)
- Answers are shipped to the client, so anyone can read them in devtools.
- Pageviews ≠ what Malaysians actually think of first. Plan: switch to player-answer counts (Supabase) once there are players.
- Only topics Wikipedia covers well. Slang, peribahasa, local brands etc. need hand-made lists.
