#!/usr/bin/env python3
"""Peribahasa prompts: "name an animal / fruit / body part / food that appears in a peribahasa".

Source: proverb phrases from the mesolitica/peribahasa-instructions dataset on Hugging Face
(~8.5k entries). We only use the proverb text to count words; the dataset's meanings are not
shipped. Rarity = how many proverbs contain the word (most used = most obvious).

  python3 scripts/build_peribahasa.py
"""
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "scripts", ".cache")
OUT = os.path.join(ROOT, "scripts", "base")
BASE = "https://huggingface.co/datasets/mesolitica/peribahasa-instructions/resolve/main/"
UA = "SejutaDataBuilder/0.1 (educational trivia game)"
MIN_COUNT = 1

# word: extra accepted spellings/synonyms (all matched as whole words in the proverb text)
VOCAB = {
    "haiwan": dict(q="Namakan satu haiwan yang ada dalam peribahasa Melayu", words={
        "kucing": [], "anjing": [], "harimau": ["rimau"], "gajah": [], "kerbau": [], "lembu": [], "kambing": [],
        "ayam": [], "itik": [], "angsa": [], "burung": [], "gagak": [], "helang": ["lang"], "merak": [],
        "merpati": [], "pipit": [], "tekukur": [], "punai": [], "enggang": [], "bangau": [], "belatuk": [],
        "kakaktua": ["kakatua"], "nuri": [], "murai": [], "bubut": [], "kelawar": [], "tikus": [], "monyet": [],
        "kera": [], "beruk": [], "lotong": [], "ungka": [], "beruang": [], "babi": [], "rusa": [], "kancil": [],
        "pelanduk": [], "kijang": [], "landak": [], "tupai": [], "musang": [], "buaya": [], "biawak": [],
        "ular": [], "katak": [], "kodok": [], "cicak": [], "kura-kura": ["kura kura"], "penyu": [],
        "labi-labi": ["labi labi"], "ikan": [], "udang": [], "ketam": [], "siput": [], "lintah": [], "cacing": [],
        "semut": [], "lebah": [], "tebuan": [], "nyamuk": [], "lalat": [], "kumbang": [], "rama-rama": ["rama rama"],
        "kupu-kupu": ["kupu kupu"], "belalang": [], "cengkerik": [], "pacat": [], "kuda": [], "unta": [],
        "keldai": [], "singa": [], "serigala": [], "jerung": ["yu"], "paus": [], "sotong": [], "kerang": [],
        "tiram": [], "belut": [], "haruan": [], "keli": [], "sepat": [], "puyu": [], "tenggiling": [],
        "badak": [], "biri-biri": ["biri biri"], "kutu": [], "pijat": ["pijat-pijat"], "ulat": [], "tuma": [],
        "pungguk": [], "kelekatu": [], "anai-anai": ["anai anai"], "kunang-kunang": ["kunang kunang"],
        "lipas": [], "lebah": [], "katak puru": [], "ayam jantan": [], "kambing hitam": [],
    }),
    "buah": dict(q="Namakan satu buah atau tumbuhan yang ada dalam peribahasa Melayu", words={
        "kelapa": ["nyiur"], "pisang": [], "durian": [], "mentimun": ["timun"], "nangka": [], "cempedak": [],
        "rambutan": [], "manggis": [], "langsat": [], "mangga": ["pelam", "mempelam"], "betik": [],
        "nanas": ["nenas"], "tebu": [], "padi": [], "labu": [], "terung": [], "keladi": [], "ubi": [],
        "rotan": [], "buluh": [], "aur": [], "pinang": [], "sirih": [], "kapas": [], "lalang": [],
        "cendawan": [], "bunga": [], "mawar": [], "melati": [], "cempaka": [], "halia": [], "kunyit": [],
        "lada": [], "cili": [], "bawang": [], "kacang": [], "jagung": [], "tembikai": [], "delima": [],
        "limau": [], "asam": [], "petai": [], "jering": [], "rumput": [], "beringin": [], "pandan": [],
        "kemiri": [], "kundur": [], "bayam": [], "kangkung": [], "rebung": [], "enau": [], "nipah": [],
        "rumbia": [], "sagu": [], "kenari": [], "kurma": [], "jambu": [], "salak": [], "duku": [],
        "pegaga": [], "serai": [], "cengkih": [], "lengkuas": [], "keranji": [],
    }),
    "badan": dict(q="Namakan satu anggota badan yang ada dalam peribahasa Melayu", words={
        "kepala": [], "rambut": [], "mata": [], "telinga": [], "hidung": [], "mulut": [], "lidah": [],
        "gigi": [], "bibir": [], "tangan": [], "kaki": [], "jari": [], "kuku": [], "perut": [], "hati": [],
        "jantung": [], "darah": [], "tulang": [], "kulit": [], "dahi": [], "muka": [], "bahu": [], "leher": [],
        "dada": [], "punggung": [], "lutut": [], "tumit": [], "betis": [], "paha": [], "pinggang": [],
        "siku": [], "lengan": [], "dagu": [], "pipi": [], "kening": [], "bulu": [], "otak": [], "urat": [],
        "tengkuk": [], "ketiak": [], "pusat": [], "rusuk": [], "tapak": ["telapak"], "jari kelingking": ["kelingking"],
        "ibu jari": [], "buku lali": [], "biji mata": [], "anak tekak": ["tekak"], "jambul": [], "janggut": [],
        "misai": ["kumis"], "air mata": [],
    }),
    "dapur": dict(q="Namakan satu makanan atau barang dapur yang ada dalam peribahasa Melayu", words={
        "nasi": [], "garam": [], "gula": [], "santan": [], "minyak": [], "cuka": [], "kuah": [], "gulai": [],
        "sambal": [], "beras": [], "emping": [], "lemang": [], "ketupat": [], "dodol": [], "kuih": ["kue"],
        "belacan": [], "tempoyak": [], "madu": [], "susu": [], "telur": [], "daging": [], "periuk": [],
        "belanga": [], "kuali": [], "sudu": [], "pinggan": [], "mangkuk": [], "senduk": [], "lesung": [],
        "tungku": [], "kerak": [], "bubur": [], "tepung": [], "lemak": [], "budu": [], "cencaluk": [],
        "pekasam": [], "kicap": [], "serunding": [], "rendang": [], "lepat": [], "apam": [], "wajik": [],
        "kayu api": [], "pisau": [], "parang": [], "cawan": [], "tempayan": [],
        "tudung saji": [], "nyiru": [], "bakul": [], "pelita": [],
    }),
}


def fetch(name):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, "peribahasa-" + name)
    if not os.path.exists(path):
        req = urllib.request.Request(BASE + name, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as f:
            f.write(r.read())
    with open(path) as f:
        return json.load(f)


def proverbs():
    rows = fetch("train.json") + fetch("test.json")
    out = set()
    for row in rows:
        if isinstance(row, list) and row and isinstance(row[0], str):
            p = " ".join(row[0].split())
            if len(p.split()) >= 3:  # skip 1-2 word simpulan bahasa like "ada angin"
                out.add(p)
    return sorted(out)


def norm(s):
    s = s.lower().replace("-", " ")
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", s).split())


def tiered(items):
    n = len(items)
    sejuta = max(1, round(n * 0.05))
    out = []
    for i, a in enumerate(items):
        r = i / n
        if i >= n - sejuta:
            t = 100
        elif r < 0.15:
            t = 10
        elif r < 0.45:
            t = 30
        elif r < 0.75:
            t = 60
        else:
            t = 85
        out.append({**a, "t": t})
    return out


def main():
    corpus = proverbs()
    normed = [(p, " " + norm(p) + " ") for p in corpus]
    print(f"{len(corpus)} proverbs", file=sys.stderr)
    for pid, cfg in VOCAB.items():
        answers = []
        for word, extra in cfg["words"].items():
            forms = {norm(word), *(norm(x) for x in extra)}
            hits = [p for p, n in normed if any(f" {f} " in n for f in forms)]
            if len(hits) < MIN_COUNT:
                continue
            # example: the shortest proverb using it, so it fits on screen
            example = min(hits, key=len)
            keys = sorted({f.replace(" ", " ") for f in forms})
            answers.append({"n": word, "k": keys, "c": len(hits), "e": example})
        # Shared words between multi-word and single entries (e.g. "ayam" vs "ayam jantan") are fine:
        # the matcher picks the exact key first.
        answers.sort(key=lambda a: (-a["c"], a["n"]))
        out = tiered(answers)
        data = {"id": f"peribahasa-{pid}", "q": cfg["q"], "strip": [],
                "answers": [{"n": a["n"], "k": a["k"], "t": a["t"], "e": a["e"]} for a in out]}
        with open(os.path.join(OUT, data["id"] + ".json"), "w") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        top = ", ".join(f"{a['n']}({a['c']})" for a in out[:6])
        rare = ", ".join(f"{a['n']}({a['c']})" for a in out if a["t"] == 100)
        print(f"- {data['id']}: {len(out)} answers | basi: {top} | sejuta: {rare}", file=sys.stderr)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import overrides
    overrides.build_all()


if __name__ == "__main__":
    main()
