"""Newest (2025-26) Malaysian-origin answers missing from restoran, brand and kereta (Cho, 2026-12-10).
Each checked on the web: Vulcan Post / The Star (Jom Cha), FMT / Utusan (India Gate), Vulcan Post / BFM (Dododots),
Malay Mail / The Star (Machino), Vulcan Post (Applecrumby), L'Officiel / Watsons (Chuck's), AutoBuzz / proton.com (Proton 2026)."""

ADD = {
 "restoran": {
  "remove": [], "alias": {},
  "add": [
   ["Jom Chá", ["jom cha", "jomcha", "jom cha by farm fresh"], 60,
    "Jenama teh susu milik Farm Fresh; kedai pertamanya dibuka di 1 Utama pada Ogos 2022."],
   ["India Gate", ["india gate restaurant", "restoran india gate"], 85,
    "Rangkaian restoran India halal yang bermula di Cyberjaya pada 2017, diasaskan oleh anak kampung dari Batu Gajah."],
  ],
 },
 "brand": {
  "remove": [], "alias": {},
  "add": [
   ["Dododots", ["dodo dots", "dodoskin"], 60,
    "Jenama pelekat jerawat Malaysia yang tular, diasaskan oleh Esther Erin dan Ethan Wong pada 2021."],
   ["Machino", ["machino shoes"], 85,
    "Jenama kasut wanita yang diasaskan pada 2020 oleh adik-beradik dari Melaka; tersenarai dalam Forbes 30 Under 30 Asia 2026."],
   ["Applecrumby", ["apple crumby"], 85,
    "Jenama penjagaan bayi dari Petaling Jaya yang diasaskan pada 2012."],
   ["Chuck's", ["chucks", "chuck s"], 85,
    "Jenama penjagaan kulit yang diasaskan oleh pempengaruh Jane Chuck pada 2019."],
  ],
 },
 "kereta": {
  "remove": [], "add": [],
  "alias": {
   "Proton e.MAS 7": ["e mas 7 phev", "emas 7 phev", "emas 7 hybrid"],
   "Proton S70": ["s70 rs", "s70 lite", "s70 prime"],
  },
 },
}
