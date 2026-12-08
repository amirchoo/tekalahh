#!/usr/bin/env python3
"""Hand-made prompts (scripts/manual/*.json) -> scripts/base/<id>.json, then overrides.py -> public/data

Source format: {"id", "q", "strip": [...], "answers": [{"n": name, "a": [aliases], "t": tier, "f": fact}]}
Tiers here are judgment calls, not measured. Replace with player-answer counts once there's a backend.
"""
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_data import keyify  # same normalisation as the Wikipedia prompts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "scripts", "base")

for path in sorted(glob.glob(os.path.join(ROOT, "scripts", "manual", "*.json"))):
    with open(path) as f:
        src = json.load(f)
    strip = set(src.get("strip", []))
    seen, answers = set(), []
    order = {10: 0, 30: 1, 60: 2, 85: 3, 100: 4}
    for a in sorted(src["answers"], key=lambda a: order[a["t"]]):
        keys = {keyify(x, strip) for x in [a["n"], *a.get("a", [])]} - seen
        seen |= keys
        if keys:
            answers.append({"n": a["n"], "k": sorted(keys), "t": a["t"], "f": a.get("f")})
    data = {"id": src["id"], "q": src["q"], "strip": sorted(strip), "answers": answers}
    with open(os.path.join(OUT, src["id"] + ".json"), "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"- {src['id']}: {len(answers)} answers", file=sys.stderr)

import overrides  # noqa: E402
overrides.build_all()
