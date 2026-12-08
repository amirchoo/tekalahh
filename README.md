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
    npm run dev        # then open http://localhost:5173/admin

- Local only: the page and its save endpoint exist only under `npm run dev` and are not in production builds.
- Browse every prompt, filter answers, type a guess to see what it matches, change name / tier / aliases / fact, remove or add answers, edit the question text, preview the next 14 days.
- Each change saves to `scripts/overrides.json` and rebuilds `public/data` at once. Every fix has an Undo.
- To go live: commit `scripts/overrides.json` + `public/data` and push to `main`.
- Prompts with fewer than 15 answers (`MIN_ANSWERS` in `scripts/overrides.py`) are left out of the daily list but still built; add answers in admin and they come back.
- Adding or removing whole prompts (including crossing the 15-answer line) reshuffles the future schedule; other answer fixes do not.

## Game rules in code
- `src/lib/game.js`: day number (Malaysia time, day 1 = 8 Dec 2026), daily prompt schedule (seeded, all prompts used before repeats), tiers, share text, localStorage.
- `src/lib/match.js`: typo-tolerant matching. Ties go to the more common answer.
- Refreshing mid-question counts that question as a miss.

## Known limits (v1)
- Answers are shipped to the client, so anyone can read them in devtools.
- Pageviews ≠ what Malaysians actually think of first. Plan: switch to player-answer counts (Supabase) once there are players.
- Only topics Wikipedia covers well. Slang, peribahasa, local brands etc. need hand-made lists.
