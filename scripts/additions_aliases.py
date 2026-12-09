"""One-off: short forms, English names and missing answers found by testing real guesses (2026-12-09).
Merge: python3 scripts/merge_additions.py additions_aliases
"""

def stations(names):
    return [(f"Stesen {n}", [n, f"LRT {n}"], 60, None) for n in names]

ADD = {
    "uni": {
        "remove": [],
        "alias": {
            "Universiti Putra Malaysia": ["UPM"],
            "Universiti Sains Malaysia": ["USM"],
            "Universiti Teknologi Malaysia": ["UTM"],
            "Universiti Malaya": ["UM"],
            "Universiti Utara Malaysia": ["UUM"],
            "Universiti Islam Antarabangsa Malaysia": ["UIAM", "IIUM", "UIA"],
            "Universiti Malaysia Sabah": ["UMS"],
            "Universiti Teknologi Petronas": ["UTP"],
            "Universiti Multimedia": ["MMU", "Multimedia University"],
            "Monash University Malaysia": ["Monash", "Universiti Monash"],
            "Asia Pacific University of Technology & Innovation": ["APU", "Asia Pacific University"],
            "Universiti Kuala Lumpur": ["UniKL"],
            "Universiti Pendidikan Sultan Idris": ["UPSI"],
            "Universiti Malaysia Terengganu": ["UMT"],
            "Universiti Malaysia Pahang Al-Sultan Abdullah": ["UMP", "UMPSA", "Universiti Malaysia Pahang"],
            "Universiti Sains Islam Malaysia": ["USIM"],
            "Universiti Malaysia Kelantan": ["UMK"],
        },
        "add": [
            ("Universiti Kebangsaan Malaysia", ["UKM", "National University of Malaysia"], 30,
             "Universiti awam yang ditubuhkan pada 1970. Kampus utamanya di Bangi, Selangor."),
        ],
    },
    "jambatan": {
        "remove": [],
        "alias": {
            "Tambak Johor": ["Causeway", "Johor Causeway", "Johor-Singapore Causeway"],
            "Jambatan Sultan Abdul Halim Muadzam Shah": ["Jambatan Kedua", "Jambatan Kedua Pulau Pinang", "Second Penang Bridge"],
            "Langkawi Sky Bridge": ["Sky Bridge", "Skybridge"],
        },
        "add": [],
    },
    "masjid": {
        "remove": [],
        "alias": {
            "Masjid Negara": ["National Mosque"],
            "Masjid Tengku Tengah Zaharah": ["Floating Mosque", "Masjid Terapung"],
        },
        "add": [],
    },
    "airport": {
        "remove": [],
        "alias": {"Lapangan Terbang Antarabangsa Kota Kinabalu": ["KKIA"]},
        "add": [],
    },
    "gunung": {
        "remove": [],
        "alias": {},
        "add": [
            ("Bukit Broga", ["Broga Hill", "Broga"], 30, "Bukit popular untuk mendaki waktu subuh, di Semenyih, Selangor."),
            ("Bukit Fraser", ["Fraser's Hill", "Fraser Hill", "Fraser"], 30, "Stesen bukit zaman British di Raub, Pahang."),
            ("Gunung Ulu Kali", ["Genting", "Genting Highlands", "Ulu Kali"], 30, "Gunung tempat terletaknya Genting Highlands, di sempadan Pahang dan Selangor."),
        ],
    },
    "lebuhraya": {
        "remove": [],
        "alias": {
            "Lebuhraya Damansara–Puchong": ["LDP"],
            "Lebuhraya Baru Pantai": ["NPE", "New Pantai Expressway"],
            "Lebuhraya Duta–Ulu Klang": ["DUKE"],
            "Lebuhraya Guthrie": ["GCE", "Guthrie Corridor"],
            "Lebuhraya Bertingkat Damansara–Shah Alam": ["DASH"],
        },
        "add": [],
    },
    "stesen": {
        "remove": [],
        "alias": {},
        # Kelana Jaya and Ampang/Sri Petaling line stations missing from the Wikipedia build.
        "add": stations([
            "KLCC", "Masjid Jamek", "Pasar Seni", "Ampang Park", "Gombak", "Plaza Rakyat", "Bangsar", "Universiti",
            "Kerinchi", "Abdullah Hukum", "Taman Bahagia", "Taman Paramount", "Asia Jaya", "Taman Jaya", "Dang Wangi",
            "Kampung Baru", "Damai", "Dato' Keramat", "Jelatek", "Setiawangsa", "Sri Rampai", "Wangsa Maju",
            "Taman Melati", "Lembah Subang", "Ara Damansara", "Glenmarie", "SS18", "SS15", "Wawasan", "Sentul Timur",
            "Sentul", "PWTC", "Sultan Ismail", "Bandaraya", "Kelana Jaya",
        ]),
    },
    "mall": {
        "remove": [],
        "alias": {
            "Suria KLCC": ["KLCC"],
            "Berjaya Times Square": ["Times Square"],
            "Plaza Sungei Wang": ["Sungei Wang", "Sungai Wang"],
            "Plaza Low Yat": ["Low Yat", "Lowyat"],
            "LaLaport Bukit Bintang City Centre": ["LaLaport", "LaLaport BBCC", "BBCC"],
        },
        "add": [],
    },
    "mall-kuala-lumpur": {
        "remove": [],
        "alias": {
            "Suria KLCC": ["KLCC"],
            "Berjaya Times Square": ["Times Square"],
            "Plaza Sungei Wang": ["Sungei Wang", "Sungai Wang"],
            "Plaza Low Yat": ["Low Yat", "Lowyat"],
            "LaLaport Bukit Bintang City Centre": ["LaLaport", "LaLaport BBCC", "BBCC"],
        },
        "add": [],
    },
    "hospital": {
        "remove": [],
        "alias": {
            "Institut Jantung Negara": ["IJN"],
            "Gleneagles Hospital Kuala Lumpur": ["Gleneagles", "Gleneagles KL"],
            "Hospital Canselor Tuanku Muhriz UKM": ["HUKM", "PPUKM", "Hospital UKM"],
        },
        "add": [],
    },
    "stadium": {
        "remove": [],
        "alias": {"Stadium Sultan Mizan Zainal Abidin": ["Sultan Mizan"]},
        "add": [],
    },
}
