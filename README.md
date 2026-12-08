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
- Output: `public/data/index.json` + `public/data/p/<id>.json`. API responses are cached in `scripts/.cache` (gitignored).
- `norm()`/`keyify()` exist in both the Python builder and `src/lib/match.js` — change them together.

## Game rules in code
- `src/lib/game.js`: day number (Malaysia time, day 1 = 8 Dec 2026), daily prompt schedule (seeded, all prompts used before repeats), tiers, share text, localStorage.
- `src/lib/match.js`: typo-tolerant matching. Ties go to the more common answer.
- Refreshing mid-question counts that question as a miss.

## Known limits (v1)
- Answers are shipped to the client, so anyone can read them in devtools.
- Pageviews ≠ what Malaysians actually think of first. Plan: switch to player-answer counts (Supabase) once there are players.
- Only topics Wikipedia covers well. Slang, peribahasa, local brands etc. need hand-made lists.
