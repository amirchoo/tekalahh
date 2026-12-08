#!/usr/bin/env python3
"""Base data + hand fixes -> what the game serves.

  scripts/base/<id>.json     untouched output of the build_* scripts (never edit by hand)
  scripts/overrides.json     your fixes, written by the /admin page (npm run dev) or by hand
  public/data/p/<id>.json    base with fixes applied, served to players
  public/data/index.json     prompt list

Because the public files are always rebuilt from base, undoing a fix is just deleting it.

overrides.json shape, per prompt id (every part optional):
  {
    "q": "new question text",
    "edit":   {"<name in base>": {"n": "new display name", "t": 30, "a": ["extra alias"], "f": "fact" or ""}},
    "remove": ["<name after edits>"],
    "add":    [{"n": "name", "a": ["alias"], "t": 60, "f": "fact"}]
  }
Aliases you add win over the same alias on any other answer.

Run:  python3 scripts/overrides.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_data import keyify  # same normalisation as the game

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "scripts", "base")
OVERRIDES = os.path.join(ROOT, "scripts", "overrides.json")
# Hand-checked "most common first" order per prompt (from an outside AI ranking, top part only,
# verified by Claude). Listed names go first in this order; the rest keep their base order after.
RANK = os.path.join(ROOT, "scripts", "rank.json")
OUT = os.path.join(ROOT, "public", "data")
TIERS = (10, 30, 60, 85, 100)
# Prompts with fewer answers than this stay out of the daily list: with ~8 answers, "rare"
# just means "knows the list". Their files are still written (players mid-round keep working)
# and they come back on their own once fixes push them over the line. Cho's call: 15 on 2026-12-08, raised to 30 on 2026-12-09.
MIN_ANSWERS = 30
# Tier shape for every prompt (Cho, 2026-12-08): exactly one 100 (the rarest answer), only the
# 2 most common at 10 (3 when the list has 30+ answers), and the rest split mostly towards
# Biasa: 45% at 30, 35% at 60, 20% at 85. Rank = current tier, then list order (the builders
# list most-viewed / most-obvious first), so builder and admin tiers act as rank hints.
TOP_SMALL, TOP_BIG, TOP_BIG_FROM = 2, 3, 30
MIDDLE = ((30, 0.45), (60, 0.35), (85, 0.20))


def load_overrides():
    if not os.path.exists(OVERRIDES):
        return {}
    with open(OVERRIDES) as f:
        return json.load(f)


def apply(data, ov, ranked=()):
    if not ov:
        return dict(data, answers=retier(data["answers"], ranked=ranked))
    strip = set(data.get("strip", []))
    answers = [dict(a, k=list(a["k"])) for a in data["answers"]]
    forced = {}  # key -> answer that must own it
    pinned = set()  # answers whose tier was set by hand

    def keys_for(a, aliases):
        return {keyify(x, strip) for x in [a["n"], *aliases] if x and x.strip()}

    for name, e in (ov.get("edit") or {}).items():
        a = next((x for x in answers if x["n"] == name), None)
        if not a:
            continue  # base changed since the fix was made; skip quietly
        if e.get("n"):
            a["n"] = e["n"].strip()
        if e.get("t") in TIERS:
            a["t"] = e["t"]
            pinned.add(a["n"])
        if "f" in e:
            if e["f"]:
                a["f"] = e["f"].strip()
            else:
                a.pop("f", None)
        new = keys_for(a, e.get("a") or [])
        a["k"] = sorted(set(a["k"]) | new)
        for k in new:
            forced[k] = a

    gone = set(ov.get("remove") or [])
    answers = [a for a in answers if a["n"] not in gone]

    for e in ov.get("add") or []:
        if not e.get("n") or e.get("t") not in TIERS:
            continue
        a = {"n": e["n"].strip(), "k": [], "t": e["t"]}
        if e.get("f"):
            a["f"] = e["f"].strip()
        a["k"] = sorted(keys_for(a, e.get("a") or []))
        answers = [x for x in answers if x["n"] != a["n"]]
        answers.append(a)
        pinned.add(a["n"])
        for k in a["k"]:
            forced[k] = a

    for a in answers:
        a["k"] = [k for k in a["k"] if forced.get(k, a) is a]
    answers = [a for a in answers if a["k"]]
    answers = retier(answers, pinned, ranked)  # also sorts: common first, like the builders
    out = dict(data, answers=answers)
    if ov.get("q"):
        out["q"] = ov["q"].strip()
    return out


def retier(answers, pinned=(), ranked=()):
    """Reassign tiers by rank to the shape above. ranked = names in "most common first" order,
    placed first. pinned = names whose tier was set by hand: a hand-set 10 goes to the very
    front, a hand-set 100 becomes the one 100."""
    pos = {n: i for i, n in enumerate(ranked)}
    n = len(answers)
    if not n:
        return answers

    def key(ia):
        i, a = ia
        if a["n"] in pinned and a["t"] == 10:
            return (0, 0, i)
        if a["n"] in pinned and a["t"] == 100:
            return (3, 0, i)
        if a["n"] in pos:
            return (1, pos[a["n"]], i)
        return (2, TIERS.index(a["t"]), i)

    ranked = [a for _, a in sorted(enumerate(answers), key=key)]
    top = min(TOP_BIG if n >= TOP_BIG_FROM else TOP_SMALL, max(n - 1, 0))
    mid = n - top - 1 if n > top else 0
    counts = [round(mid * share) for _, share in MIDDLE[:-1]]
    counts.append(mid - sum(counts))
    tiers = [10] * top + [t for (t, _), c in zip(MIDDLE, counts) for _ in range(c)] + [100]
    return [dict(a, t=t) for a, t in zip(ranked, tiers[-n:] if n < len(tiers) else tiers)]


def build_all():
    overrides = load_overrides()
    ranks = json.load(open(RANK)) if os.path.exists(RANK) else {}
    pdir = os.path.join(OUT, "p")
    os.makedirs(pdir, exist_ok=True)
    ids = [f[:-5] for f in sorted(os.listdir(BASE)) if f.endswith(".json")]  # filename order, as before
    for f in os.listdir(pdir):
        if f.endswith(".json") and f[:-5] not in ids:
            os.remove(os.path.join(pdir, f))
    index, hidden = [], []
    for pid in ids:
        with open(os.path.join(BASE, pid + ".json")) as fh:
            data = apply(json.load(fh), overrides.get(pid), ranks.get(pid, ()))
        with open(os.path.join(pdir, pid + ".json"), "w") as fh:
            json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        entry = {"id": pid, "q": data["q"], "count": len(data["answers"])}
        (index if entry["count"] >= MIN_ANSWERS else hidden).append(entry)
    with open(os.path.join(OUT, "index.json"), "w") as f:
        # the game reads "prompts" only; "hidden" is for the admin page
        json.dump({"source": "Wikipedia (CC BY-SA 4.0)", "prompts": index, "hidden": hidden}, f, ensure_ascii=False, indent=1)
    unknown = sorted(set(overrides) - set(ids))
    if unknown:
        print(f"overrides for missing prompts (ignored): {', '.join(unknown)}", file=sys.stderr)
    print(f"public data: {len(index)} prompts in play, {len(hidden)} hidden (<{MIN_ANSWERS} answers), "
          f"{len(overrides)} with fixes, {len(ranks)} ranked", file=sys.stderr)


if __name__ == "__main__":
    build_all()
