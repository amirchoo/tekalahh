#!/usr/bin/env python3
"""Merge a bulk additions file (additions_food.py, additions_hidden.py, ...) into overrides.json, skipping any answer
or alias whose key another answer already owns. Run python3 scripts/overrides.py afterwards.

  python3 scripts/merge_additions.py [additions_module] [--dry]   (default additions_food)
"""
import importlib, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_data import keyify

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OV = os.path.join(ROOT, "scripts", "overrides.json")
sq = lambda k: k.replace(" ", "")
dry = "--dry" in sys.argv
mods = [a for a in sys.argv[1:] if not a.startswith("--")]
ADD = importlib.import_module(mods[0] if mods else "additions_food").ADD
ov = json.load(open(OV))

for pid, spec in ADD.items():
    cur = json.load(open(os.path.join(ROOT, "public", "data", "p", pid + ".json")))
    base = json.load(open(os.path.join(ROOT, "scripts", "base", pid + ".json")))
    strip = set(cur.get("strip", []))
    o = ov.setdefault(pid, {})
    owner = {sq(k): a["n"] for a in cur["answers"] for k in a["k"]}
    names = {a["n"] for a in cur["answers"]}
    key = lambda s: sq(keyify(s, strip))
    log = []

    gone = [n for n in spec.get("remove", []) if n in names]
    log += [f"  ? remove {n}: not found" for n in spec.get("remove", []) if n not in names]
    if gone:
        o["remove"] = sorted(set(o.get("remove", [])) | set(gone))
        for k, n in list(owner.items()):
            if n in gone:
                del owner[k]

    # display name -> name in base (admin edits may have renamed it)
    renamed = {e["n"]: b for b, e in (o.get("edit") or {}).items() if e.get("n")}
    base_names = {a["n"] for a in base["answers"]}
    added_names = {a["n"] for a in o.get("add", [])}
    for name, aliases in spec.get("alias", {}).items():
        new = [x for x in aliases if key(x) not in owner]
        log += [f"  - alias {x!r} for {name}: already {owner[key(x)]}" for x in aliases if key(x) in owner and owner[key(x)] != name]
        if not new:
            continue
        if name not in names:
            log.append(f"  ? alias target {name}: not found")
            continue
        for x in new:
            owner[key(x)] = name
        if name in added_names:  # an answer from a previous "add": extend it there
            a = next(a for a in o["add"] if a["n"] == name)
            a["a"] = a.get("a", []) + new
        else:
            b = renamed.get(name, name)
            if b not in base_names:
                log.append(f"  ? alias target {name}: not in base")
                continue
            e = o.setdefault("edit", {}).setdefault(b, {})
            e["a"] = e.get("a", []) + new

    n_add = 0
    for name, aliases, t, fact in spec["add"]:
        if key(name) in owner:
            log.append(f"  - skip {name}: already {owner[key(name)]}")
            continue
        keep = [x for x in aliases if key(x) not in owner]
        log += [f"  - alias {x!r} of new {name}: already {owner[key(x)]}" for x in aliases if key(x) in owner]
        for x in [name, *keep]:
            owner[key(x)] = name
        entry = {"n": name, "t": t, "a": keep}
        if fact:
            entry["f"] = fact
        o.setdefault("add", []).append(entry)
        n_add += 1
    print(f"{pid}: {len(cur['answers'])} -> ~{len(cur['answers']) - len(gone) + n_add} (+{n_add}, -{len(gone)})")
    print("\n".join(log))

if not dry:
    with open(OV, "w") as f:
        json.dump(ov, f, ensure_ascii=False, indent=2)
        f.write("\n")
