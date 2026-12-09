#!/usr/bin/env python3
"""Build Sejuta prompt data from Wikipedia.

For each prompt: crawl Wikipedia categories -> answer titles, then fetch
60-day pageviews (rarity proxy), redirects (aliases) and the Malay/English
interlanguage title (display name + alias). Writes:

  scripts/base/<id>.json        answers for one prompt (untouched)
then runs scripts/overrides.py, which applies your fixes and writes public/data.

Stdlib only. Responses are cached in scripts/.cache so re-runs are fast and
don't hammer Wikipedia (it rate-limits anonymous clients hard).

  python3 scripts/build_data.py            # all prompts
  python3 scripts/build_data.py pulau kuih # only these ids (index is rebuilt from what's on disk)
"""
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "scripts", ".cache")
OUT = os.path.join(ROOT, "scripts", "base")  # raw output; overrides.py makes public/data
UA = "SejutaDataBuilder/0.1 (educational trivia game)"
MIN_ANSWERS = 15
# Per-state variants ("pulau-sabah") are built only for these ids. The rest were too small or too
# obscure to play (Cho, 2026-12-09: deleted 33 of them). Add an id here to bring one back.
KEEP_VARIANTS = {"daerah-sarawak", "pulau-sabah"}

PERSON_STOP = {
    "bin", "binti", "bt", "b", "a/l", "a/p", "al", "ap", "mohd", "muhammad", "mohammad",
    "mohamad", "mohamed", "muhamad", "md", "abdul", "abd", "ahmad", "nur", "nurul", "siti",
    "mat", "haji", "hj", "dato", "datuk", "tan", "sri", "seri", "dr", "mohammed",
}

# Each prompt: sources = [(wiki, category, depth)], depth = how many subcategory levels to follow.
# take: which members count as answers ("pages", "subcats" -> category title is the answer, or "both").
# include/exclude: regex on the raw title. strip: generic words ignored when matching.
PROMPTS = [
    dict(id="daerah", split=dict(re=r"Districts of (.+)$", q="Namakan satu daerah di {}"), descend=r"Districts of", q="Namakan satu daerah di Malaysia",
         sources=[("en", "Districts of Malaysia", 1)], take="both",
         include=r"(District|Division)$", exclude=r"council|List of|Category:Districts of",
         strip=["daerah", "district", "bahagian", "division"]),
    dict(id="stesen", split=dict(re=r"Category:(.+?) [Ll]ine stations$", q="Namakan satu stesen laluan {}"), descend=r"stations", q="Namakan satu stesen LRT, MRT atau Monorel di Lembah Klang",
         sources=[("en", "Rapid transit stations in Kuala Lumpur", 1),
                  ("en", "Rapid transit stations in Selangor", 1),
                  ("en", "Rapid transit stations in Putrajaya", 1)],
         take="pages", include=r"(LRT|MRT|Monorail|BRT|station)",
         strip=["stesen", "station", "lrt", "mrt", "monorail", "monorel", "brt"]),
    dict(id="pulau", split=dict(re=r"Islands of (.+)$", q="Namakan satu pulau di {}"), descend=r"Islands (of|in)", q="Namakan satu pulau di Malaysia",
         sources=[("en", "Islands of Malaysia", 2)], take="pages",
         exclude=r"^List of|^Borneo$|archipelago",
         strip=["pulau", "island", "islands", "kepulauan", "isle"]),
    dict(id="gunung", split=dict(re=r"(?:Mountains|Hills) of (.+)$", q="Namakan satu gunung atau bukit di {}"), descend=r"(Mountains|Hills|thousanders) (of|in)", q="Namakan satu gunung atau bukit di Malaysia",
         sources=[("en", "Mountains of Malaysia", 2), ("en", "Hills of Malaysia", 2)],
         take="pages", exclude=r"^List of|Range$",
         strip=["gunung", "mount", "mountain", "bukit", "hill", "hills", "peak"]),
    dict(id="sungai", split=dict(re=r"Rivers of (.+)$", q="Namakan satu sungai di {}"), descend=r"Rivers (of|in)", q="Namakan satu sungai di Malaysia",
         sources=[("en", "Rivers of Malaysia", 2)], take="pages", exclude=r"^List of",
         skipcat=r"stubs", strip=["sungai", "river"]),
    dict(id="pantai", descend=r"Beaches (of|in)", q="Namakan satu pantai di Malaysia",
         sources=[("en", "Beaches of Malaysia", 2)], take="pages", exclude=r"^List of",
         strip=["pantai", "beach"]),
    dict(id="tasik", descend=r"(Lakes|Waterfalls|Reservoirs) (of|in)", q="Namakan satu tasik, empangan atau air terjun di Malaysia",
         sources=[("en", "Lakes of Malaysia", 2), ("en", "Waterfalls of Malaysia", 2)],
         take="pages", exclude=r"^List of",
         strip=["tasik", "lake", "air", "terjun", "waterfall", "waterfalls", "falls",
                "empangan", "dam", "reservoir"]),
    dict(id="lebuhraya", descend=r"(Expressways|Highways) (of|in)", q="Namakan satu lebuhraya di Malaysia",
         sources=[("en", "Expressways in Malaysia", 1)], take="pages",
         exclude=r"System|^AH\d|^List of|^E\d+$",
         strip=["lebuhraya", "expressway", "highway", "bypass"]),
    dict(id="mall", split=dict(re=r"Shopping malls in (.+)$", q="Namakan satu shopping mall di {}"), descend=r"Shopping malls (of|in)", q="Namakan satu shopping mall di Malaysia",
         sources=[("en", "Shopping malls in Malaysia", 2)], take="pages",
         exclude=r"^List of", skipcat=r"Defunct",
         strip=["mall", "shopping", "centre", "center"]),
    dict(id="masjid", split=dict(re=r"Mosques in (.+)$", q="Namakan satu masjid di {}"), descend=r"Mosques (of|in)", q="Namakan satu masjid di Malaysia",
         sources=[("en", "Mosques in Malaysia", 2)], take="pages", exclude=r"^List of",
         strip=["masjid", "mosque"]),
    dict(id="hospital", split=dict(re=r"Hospitals in (.+)$", q="Namakan satu hospital di {}"), descend=r"Hospitals (of|in)", q="Namakan satu hospital di Malaysia",
         sources=[("en", "Hospitals in Malaysia", 2)], take="pages", exclude=r"^List of",
         skipcat=r"Defunct", strip=["hospital"]),
    dict(id="jambatan", split=dict(re=r"Bridges in (.+)$", q="Namakan satu jambatan di {}"), descend=r"Bridges (of|in)", q="Namakan satu jambatan di Malaysia",
         sources=[("en", "Bridges in Malaysia", 2)], take="pages", exclude=r"^List of",
         strip=["jambatan", "bridge"]),
    dict(id="stadium", descend=r"(venues|stadiums) (of|in)", q="Namakan satu stadium bola di Malaysia",
         sources=[("en", "Football venues in Malaysia", 1)], take="pages", exclude=r"^List of",
         strip=["stadium", "stadia", "arena"]),
    dict(id="airport", descend=r"Airports (of|in)", q="Namakan satu lapangan terbang di Malaysia",
         sources=[("en", "Airports in Malaysia", 2)], take="pages",
         exclude=r"^List of|^Malaysia Airports$|busiest", skipcat=r"Defunct",
         strip=["lapangan", "terbang", "airport", "international", "antarabangsa",
                "airstrip", "stolport", "airfield"]),
    dict(id="uni", descend=r"universities and colleges", q="Namakan satu universiti di Malaysia",
         sources=[("en", "Public universities in Malaysia", 1),
                  ("en", "Private universities and colleges in Malaysia", 1)],
         take="both", exclude=r"Polytechnic|alumni|faculty|people|^List of|Category:.*(in|of) Malaysia$",
         skipcat=r"alumni|faculty|people|Polytechnic", strip=[]),
    dict(id="mrsm", q="Namakan satu MRSM",
         sources=[("ms", "Maktab Rendah Sains MARA", 0)], take="pages",
         exclude=r"^Maktab Rendah Sains MARA$",
         strip=["maktab", "rendah", "sains", "mara", "mrsm"]),
    dict(id="kuih", descend=r"Kuih", q="Namakan satu kuih",
         sources=[("ms", "Kuih tradisional Malaysia", 1), ("ms", "Kuih tradisional Melayu", 1)],
         take="pages", strip=["kuih", "kueh", "kue"]),
    dict(id="snek", q="Namakan satu snek Malaysia",
         sources=[("en", "Malaysian snack foods", 1)], take="pages", strip=[]),
    dict(id="mee", q="Namakan satu hidangan mee",
         sources=[("en", "Malaysian noodle dishes", 0)], take="pages",
         strip=["mee", "mi", "noodle", "noodles"]),
    dict(id="nasi", descend=r"rice dishes", q="Namakan satu hidangan nasi",
         sources=[("en", "Malaysian rice dishes", 1)], take="pages", strip=["nasi", "rice"]),
    dict(id="manis", descend=r"(desserts|pastries)", q="Namakan satu pencuci mulut Malaysia",
         sources=[("en", "Malaysian desserts", 1)], take="pages", strip=[]),
    dict(id="hantu", q="Namakan satu hantu atau makhluk mistik Melayu",
         sources=[("ms", "Hantu dalam masyarakat Melayu", 0), ("ms", "Hantu", 0)],
         take="pages", exclude=r"^Hantu$|^Rumah berhantu$|dalam masyarakat", strip=["hantu"]),
    dict(id="bola", q="Namakan satu pemain bola yang pernah main untuk Harimau Malaya",
         sources=[("en", "Malaysia men's international footballers", 0)], take="pages",
         person=True, strip=[]),
    dict(id="badminton", q="Namakan satu pemain badminton Malaysia",
         sources=[("en", "Malaysian male badminton players", 0),
                  ("en", "Malaysian female badminton players", 0)],
         take="pages", person=True, strip=[]),
    dict(id="penyanyi", q="Namakan satu penyanyi pop Malaysia",
         sources=[("en", "Malaysian male pop singers", 0), ("en", "Malaysian women pop singers", 0)],
         take="pages", person=True, strip=[]),
    # Every Malaysian singer/actor on Wikipedia. Cho tried a top-100 cap (2026-12-09) and dropped it: pageview top 100
    # rejected M. Nasir, Ziana Zain, Noh Salleh. Optional top=N keeps only the N most viewed.
    dict(id="artis", q="Namakan seorang artis Malaysia (penyanyi atau pelakon)",
         sources=[("en", "Malaysian singers", 3), ("en", "Malaysian actresses", 3), ("en", "Malaysian male actors", 3)],
         take="pages",
         # century, genre, film/TV and singer-songwriter subcats; anything else is never crawled
         descend=r"(Malaysian (male |women |female )?([\w -]+ )?(singers|singer-songwriters|actresses|actors)( by (century|medium))?|(Male actors|Actresses) from .+)$",
         skipcat=r"stubs|child|voice|stage", exclude=r"^List of", person=True, strip=[]),
    dict(id="kumpulan", q="Namakan satu kumpulan muzik atau band dari Malaysia",
         sources=[("en", "Malaysian musical groups", 2)], take="pages",
         descend=r"Malaysian .*(groups|bands)", exclude=r"^List of|discography", strip=["band", "kumpulan", "the"]),
    # Politics (Cho, 2026-12-09). "Malaysian MPs 2022–" = everyone elected to the 15th Parliament (PRU15 + by-elections)
    dict(id="parlimen", q="Namakan seorang Ahli Dewan Rakyat dalam Parlimen ke-15 (dipilih dalam PRU15 pada 2022 atau pilihan raya kecil selepasnya)",
         sources=[("en", "Malaysian MPs 2022–", 0)], take="pages", exclude=r"^List of", person=True, strip=[]),
    dict(id="menteri", q="Namakan seorang menteri kabinet Malaysia (semasa atau bekas, termasuk Perdana Menteri)",
         sources=[("en", "Government ministers of Malaysia", 1)], take="pages", descend=r"ministers of",
         skipcat=r"^Category:Lists of", exclude=r"^List of|^Ministry|^Minister of|^Ministers? ", person=True, strip=[]),
    dict(id="menteribesar", q="Namakan seorang Menteri Besar atau Ketua Menteri sesebuah negeri di Malaysia (semasa atau bekas)",
         sources=[("en", "Chief ministers of Malaysian states", 1)], take="pages",
         descend=r"(Chief ministers|Menteris Besar|Premiers?) of", skipcat=r"Deputy",
         exclude=r"^List of|^Chief Minister|^Menteri Besar|^Premier of", person=True, strip=[]),
    dict(id="parti", q="Namakan satu parti politik atau gabungan politik di Malaysia (termasuk yang telah dibubarkan)",
         sources=[("en", "Political parties in Malaysia", 1)], take="pages", descend=r"(political parties|coalitions)",
         skipcat=r"politicians|members|leaders|wing|youth|elections|logos|people|by ideology|Lists",
         exclude=r"^List of|^Politics of|^Registrar|wing$|^Youth|^Women", strip=["parti", "party"]),
    dict(id="seram", descend=r"horror films", q="Namakan satu filem seram Malaysia",
         sources=[("en", "Malaysian horror films", 1)], take="pages", strip=["filem", "film"]),
    dict(id="kereta", q="Namakan satu model kereta Proton atau Perodua",
         sources=[("en", "Proton vehicles", 0), ("en", "Perodua vehicles", 0)], take="pages",
         exclude=r"^List of|generation|^Proton$|^Perodua$", strip=["proton", "perodua"]),
    dict(id="pelawak", q="Namakan satu pelawak Malaysia",
         sources=[("en", "Malaysian comedians", 1), ("en", "Malaysian stand-up comedians", 0)],
         take="pages", descend=r"comedians", person=True, strip=[]),
    dict(id="kartun", q="Namakan satu kartun atau animasi Malaysia",
         sources=[("en", "Malaysian animated television series", 2), ("en", "Malaysian animated films", 1)],
         take="pages", descend=r"animated (television series|films)", exclude=r"^List of|episodes|Transformers|War of the Worlds|SheZow|Kuu Kuu|Supa Strikas",
         strip=["animasi", "the", "movie", "filem", "film"]),
    dict(id="realiti", q="Namakan satu rancangan realiti TV Malaysia",
         sources=[("en", "Malaysian reality television series", 1)], take="pages",
         descend=r"reality", exclude=r"^List of", strip=[]),
    dict(id="restoran", q="Namakan satu rangkaian restoran atau kafe di Malaysia",
         sources=[("en", "Restaurant chains in Malaysia", 1), ("en", "Coffeehouses in Malaysia", 0)],
         take="pages", descend=r"chains", exclude=r"^List of", strip=["restoran", "restaurant", "cafe", "kafe"]),
    dict(id="kelabbola", q="Namakan satu kelab bola sepak Malaysia",
         sources=[("en", "Football clubs in Malaysia", 1)], take="pages",
         descend=r"Football clubs in", exclude=r"^List of|women|reserves|\bII\b|U\d\d|final|season|\bcup\b",
         strip=["fc", "f c", "football", "club", "kelab", "bola", "sepak", "city"]),
    dict(id="drama", q="Namakan satu drama TV Melayu",
         sources=[("en", "Malaysian drama television series", 1)],
         take="pages", descend=r"drama television series", exclude=r"^List of|Upin|BoBoiBoy|Akademi Fantasia|animated",
         strip=["drama"]),
    dict(id="bank", descend=r"banks (of|in)", q="Namakan satu bank di Malaysia",
         sources=[("en", "Banks of Malaysia", 1)], take="both",
         exclude=r"^List of|Category:.*(Banks|banks) of Malaysia", skipcat=r"Defunct",
         strip=["bank", "berhad", "bhd", "malaysia", "group", "holdings", "islamic"]),
]

_last = [0.0]


def api(wiki, params):
    params = {**params, "format": "json", "formatversion": "2"}
    url = f"https://{wiki}.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
    path = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest() + ".json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    for attempt in range(8):
        wait = 1.2 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.load(r)
            with open(path, "w") as f:
                json.dump(data, f)
            return data
        except urllib.error.HTTPError as e:
            delay = int(e.headers.get("retry-after") or 5) + 1
            print(f"    http {e.code}, waiting {delay}s", file=sys.stderr)
            time.sleep(delay)
        except Exception as e:  # network blip
            print(f"    {e}, retrying", file=sys.stderr)
            time.sleep(5)
    raise SystemExit("giving up: " + url)


def cat_prefix(wiki):
    return "Kategori:" if wiki == "ms" else "Category:"


def members(wiki, cat):
    out, cont = [], {}
    while True:
        d = api(wiki, {"action": "query", "list": "categorymembers", "cmtitle": cat,
                       "cmlimit": 500, "cmtype": "page|subcat", **cont})
        out += d.get("query", {}).get("categorymembers", [])
        if "continue" not in d:
            return out
        cont = {"cmcontinue": d["continue"]["cmcontinue"]}


def crawl(p):
    """Return {wiki: {article title: set(categories it was found in)}} for a prompt."""
    found = {}
    inc = re.compile(p["include"]) if p.get("include") else None
    exc = re.compile(p["exclude"], re.I) if p.get("exclude") else None
    skip = re.compile(p["skipcat"], re.I) if p.get("skipcat") else None
    # Only follow classification categories ("Islands of Pahang"), never a category about
    # one thing ("Category:Langkawi"), or its airport and cable car become answers.
    desc = re.compile(p.get("descend", r"."), re.I)
    take = p["take"]
    for wiki, cat, depth in p["sources"]:
        pre = cat_prefix(wiki)
        seen, frontier = set(), [(pre + cat, 0)]
        titles = found.setdefault(wiki, {})
        add = lambda name, parent: titles.setdefault(name, set()).add(parent)
        while frontier:
            c, lvl = frontier.pop()
            if c in seen:
                continue
            seen.add(c)
            for m in members(wiki, c):
                t = m["title"]
                if m["ns"] == 14:
                    if skip and skip.search(t):
                        continue
                    if take in ("subcats", "both"):
                        name = t[len(pre):]
                        if (not inc or inc.search(name)) and not (exc and exc.search(t)):
                            add(name, c)
                    if lvl < depth and desc.search(t):
                        frontier.append((t, lvl + 1))
                    elif not desc.search(t) and not (exc and exc.search(t)):
                        # A category about one thing ("Category:Tioman Island"): its main
                        # article is the answer; don't crawl inside it.
                        add(t[len(pre):], c)
                elif m["ns"] == 0 and take in ("pages", "both"):
                    if (not inc or inc.search(t)) and not (exc and exc.search(t)):
                        add(t, c)
    return found


def page_info(wiki, titles):
    """pageviews sum, redirects, other-language title; resolves redirects."""
    other = "ms" if wiki == "en" else "en"
    info = {}
    titles = sorted(titles)
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        cont = {}
        while True:
            d = api(wiki, {"action": "query", "titles": "|".join(chunk), "redirects": 1,
                           "prop": "pageviews|redirects|langlinks", "rdlimit": "max",
                           "rdnamespace": 0, "lllang": other, "lllimit": "max", **cont})
            q = d.get("query", {})
            final = {t: t for t in chunk}
            for m in q.get("normalized", []) + q.get("redirects", []):
                for t, f in final.items():
                    if f == m["from"]:
                        final[t] = m["to"]
            back = {}
            for t, f in final.items():
                back.setdefault(f, set()).add(t)
            for pg in q.get("pages", []):
                if pg.get("missing") or "pageid" not in pg:
                    continue
                e = info.setdefault(pg["title"], {"views": 0, "alias": set(), "other": None, "req": set()})
                e["req"] |= back.get(pg["title"], {pg["title"]})
                pv = pg.get("pageviews")
                if pv:
                    e["views"] = sum(v or 0 for v in pv.values())
                for r in pg.get("redirects", []):
                    e["alias"].add(r["title"])
                for ll in pg.get("langlinks", []):
                    e["other"] = ll.get("title")
            if "continue" not in d:
                break
            cont = {k: v for k, v in d["continue"].items()}
    return info


def norm(s):
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"\(.*?\)", " ", s)
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9/]+", " ", s)
    return " ".join(s.split())


def keyify(s, strip):
    words = [w for w in norm(s).replace("/", " ").split() if w not in strip]
    k = " ".join(words)
    return k if len(k) >= 2 else norm(s).replace("/", " ")


STATES = ("Johor|Kedah|Kelantan|Melaka|Malacca|Negeri Sembilan|Pahang|Perak|Perlis|Pulau Pinang|"
          "Penang|Sabah|Sarawak|Selangor|Terengganu|Kuala Lumpur|Putrajaya|Labuan|Malaysia")


def clean_display(s):
    s = re.sub(r"\s*\(.*?\)\s*", " ", s).strip()
    s = re.sub(rf",\s*({STATES})$", "", s)  # "Sepang, Selangor" -> "Sepang"
    return s


def junk_alias(title):
    # Redirects that are really other topics: laws, years, long phrases.
    return bool(re.search(r"\b(1[6-9]|20)\d\d\b|\bAct\b|\bAgreement\b|\bList of\b", title)) or len(title.split()) > 6


def build(p):
    strip = set(p["strip"])
    found = crawl(p)
    answers = []
    for wiki, titles in found.items():
        if not titles:
            continue
        for title, e in page_info(wiki, set(titles)).items():
            if re.match(r"(List of|Lists of|Senarai) ", title):  # a redirect can land on a list page
                continue
            disp = title
            # Prefer the Malay title when the source is English Wikipedia.
            if wiki == "en" and e["other"] and not p.get("person"):
                disp = e["other"]
            names = {title, *(r for r in e["alias"] if not junk_alias(r))}
            if e["other"]:
                names.add(e["other"])
            keys = {keyify(n, strip) for n in names}
            keys = {k for k in keys if len(k.replace(" ", "")) >= 2}
            groups = set().union(*(titles.get(t, set()) for t in e["req"]))
            # where to read a fun fact from: the Malay article if there is one, else this one
            ms_title = title if wiki == "ms" else e["other"]
            answers.append({"n": clean_display(disp), "k": keys, "v": e["views"], "g": groups,
                            "src": (wiki, title, ms_title)})

    # Merge duplicates (same display or overlapping keys): keep the most viewed.
    answers.sort(key=lambda a: -a["v"])
    owner, merged = {}, []
    for a in answers:
        if any(k in owner for k in a["k"]) and keyify(a["n"], strip) in owner:
            continue
        a["k"] = {k for k in a["k"] if k not in owner}
        if not a["k"]:
            continue
        for k in a["k"]:
            owner[k] = a
        merged.append(a)

    if p.get("person"):
        # Allow surname/short-name answers when that token is unique in this prompt.
        tok_count = {}
        for a in merged:
            toks = {t for t in norm(a["n"]).split() if len(t) >= 4 and t not in PERSON_STOP}
            a["_t"] = toks
            for t in toks:
                tok_count[t] = tok_count.get(t, 0) + 1
        for a in merged:
            for t in a.pop("_t"):
                if tok_count[t] == 1 and t not in owner:
                    a["k"].add(t)
                    owner[t] = a

    if p.get("top"):  # merged is most viewed first
        merged = merged[:p["top"]]

    n = len(merged)
    if n < MIN_ANSWERS:
        print(f"  ! {p['id']}: only {n} answers, skipped", file=sys.stderr)
        return []
    add_facts(merged)
    out = [{"id": p["id"], "q": p["q"], "strip": sorted(strip), "answers": tiered(merged)}]

    # Variants: same answers split by the category they came from ("Islands of Sabah").
    sp = p.get("split")
    if sp:
        rx = re.compile(sp["re"])
        groups = {}
        for a in merged:
            for c in a["g"]:
                m = rx.search(c)
                if m and not re.search(r"Malaysia| by ", m.group(1)):
                    groups.setdefault(place_ms(m.group(1)), []).append(a)
        for label, items in sorted(groups.items()):
            seen, uniq = set(), []
            for a in items:  # keep pageview order, drop repeats
                if id(a) not in seen:
                    seen.add(id(a))
                    uniq.append(a)
            if len(uniq) < sp.get("min", 8) or len(uniq) >= n:
                continue
            if f"{p['id']}-{slug(label)}" not in KEEP_VARIANTS:
                continue
            uniq.sort(key=lambda a: -a["v"])
            out.append({"id": f"{p['id']}-{slug(label)}", "q": sp["q"].format(label),
                        "strip": sorted(strip), "answers": tiered(uniq)})
    return out


PLACE_MS = {"Penang": "Pulau Pinang", "Malacca": "Melaka", "the Federal Territories": "Wilayah Persekutuan",
            "Federal Territory of Kuala Lumpur": "Kuala Lumpur", "Federal Territory of Labuan": "Labuan",
            "Federal Territory of Putrajaya": "Putrajaya"}


def place_ms(s):
    s = PLACE_MS.get(s, s)
    s = re.sub(r"\s+[Ll]ine$", "", s)
    return s


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", norm(s)).strip("-")


def tiered(items):
    """Rarity tiers from pageview rank (most viewed = most obvious)."""
    n = len(items)
    sejuta = max(1, round(n * 0.03))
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
        item = {"n": a["n"], "k": sorted(a["k"]), "t": t}
        if a.get("f"):
            item["f"] = a["f"]
        out.append(item)
    return out


def extracts(wiki, titles):
    """Intro text of each article (plain text), 20 per request."""
    got = {}
    titles = sorted(set(titles))
    for i in range(0, len(titles), 20):
        chunk = titles[i:i + 20]
        cont = {}
        while True:
            d = api(wiki, {"action": "query", "titles": "|".join(chunk), "redirects": 1, "prop": "extracts",
                           "exintro": 1, "explaintext": 1, "exsentences": 2, "exlimit": 20, **cont})
            q = d.get("query", {})
            final = {t: t for t in chunk}
            for m in q.get("normalized", []) + q.get("redirects", []):
                for t, f in final.items():
                    if f == m["from"]:
                        final[t] = m["to"]
            by_final = {pg.get("title"): pg.get("extract") for pg in q.get("pages", []) if pg.get("extract")}
            for t, f in final.items():
                if by_final.get(f):
                    got[t] = by_final[f]
            if "continue" not in d:
                break
            cont = {k: v for k, v in d["continue"].items() if k != "continue"} | {"continue": d["continue"].get("continue", "")}
    return got


def tidy_fact(text):
    text = re.sub(r"\s*\([^()]*\)", "", text)  # drop pronunciations, dates in brackets
    text = " ".join(text.split())
    if len(text) > 230:  # keep it to what fits on a phone
        cut = text[:230]
        text = cut[: cut.rfind(". ") + 1] if ". " in cut else cut.rsplit(" ", 1)[0] + "…"
    return text if len(text) >= 25 else None


def add_facts(items):
    want_ms = [a["src"][2] for a in items if a["src"][2]]
    ms = extracts("ms", want_ms) if want_ms else {}
    want_en = [a["src"][1] for a in items if a["src"][0] == "en" and not ms.get(a["src"][2] or "")]
    en = extracts("en", want_en) if want_en else {}
    for a in items:
        wiki, title, ms_title = a["src"]
        text = ms.get(ms_title or "") or (en.get(title) if wiki == "en" else None)
        if text:
            a["f"] = tidy_fact(text)


def main():
    os.makedirs(CACHE, exist_ok=True)
    pdir = OUT
    os.makedirs(pdir, exist_ok=True)
    only = set(sys.argv[1:])
    for p in PROMPTS:
        if only and p["id"] not in only:
            continue
        print(f"- {p['id']}", file=sys.stderr)
        # drop this prompt's old files (main + variants) before writing fresh ones
        for f in os.listdir(pdir):
            if f == p["id"] + ".json" or f.startswith(p["id"] + "-"):
                os.remove(os.path.join(pdir, f))
        for data in build(p):
            with open(os.path.join(pdir, data["id"] + ".json"), "w") as f:
                json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
            print(f"  {data['id']}: {len(data['answers'])} answers", file=sys.stderr)
    import overrides  # here, not at the top: overrides imports keyify from this file
    overrides.build_all()


if __name__ == "__main__":
    main()
