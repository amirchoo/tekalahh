"""One-off: fold restoran-kafe and restoran-francais into restoran (2026-12-09)."""

ADD = {
 "restoran": {
  "remove": [],
  "alias": {
   "Starbucks": [
    "sbux",
    "starbuck"
   ],
   "Tealive": [
    "live"
   ],
   "Coffee Bean": [
    "bean",
    "bean and leaf",
    "cbtl"
   ],
   "OldTown White Coffee": [
    "old town",
    "oldtown",
    "oldtown white"
   ],
   "Pelita Nasi Kandar": [
    "pelita"
   ],
   "The Chicken Rice Shop": [
    "chicken rice",
    "tcrs"
   ],
   "The Manhattan Fish Market": [
    "mfm"
   ],
   "Big Apple Donuts and Coffee": [
    "big apple"
   ],
   "Sate Kajang Haji Samuri": [
    "haji samuri",
    "samuri",
    "sate kajang"
   ]
  },
  "add": [
   [
    "Tim Hortons",
    [
     "tim horton",
     "tim hortons",
     "timmies"
    ],
    30,
    "Rangkaian kopi dan donut dari Kanada, diasaskan pada 1964 oleh pemain hoki ais Tim Horton."
   ],
   [
    "Tiger Sugar",
    [
     "tiger sugar"
    ],
    30,
    "Jenama teh susu gula perang dari Taichung, Taiwan, terkenal dengan corak 'belang harimau' dalam cawan."
   ],
   [
    "Gong Cha",
    [
     "gong cha",
     "gongcha"
    ],
    30,
    "Jenama teh bubble dari Taiwan yang diasaskan pada 2006."
   ],
   [
    "San Francisco Coffee",
    [
     "san francisco",
     "sf"
    ],
    30,
    "Walaupun namanya Amerika, jenama kafe ini lahir di Malaysia."
   ],
   [
    "CoCo",
    [
     "coco",
     "coco fresh",
     "coco fresh and juice"
    ],
    30,
    "Jenama teh bubble dari Taiwan yang diasaskan pada 1997."
   ],
   [
    "Xing Fu Tang",
    [
     "xing fu tang",
     "xingfutang"
    ],
    60,
    "Jenama teh susu gula perang dari Taiwan yang terkenal dengan gula dimasak di depan pelanggan."
   ],
   [
    "KOI Thé",
    [
     "koi"
    ],
    60,
    "Jenama teh bubble dari Taiwan, terkenal dengan teh susu dan mutiara emas."
   ],
   [
    "Daboba",
    [
     "daboba"
    ],
    60,
    "Rangkaian minuman boba gula perang dari Malaysia."
   ],
   [
    "Bober Tea",
    [
     "bober"
    ],
    60,
    "Rangkaian bubble tea dari Malaysia."
   ],
   [
    "Each A Cup",
    [
     "each a cup"
    ],
    60,
    "Rangkaian bubble tea yang banyak di kawasan Lembah Klang."
   ],
   [
    "Coolblog",
    [
     "cool blog",
     "coolblog"
    ],
    60,
    "Rangkaian minuman sejuk dari Malaysia yang banyak di mall dan pasar raya."
   ],
   [
    "The Alley",
    [
     "alley"
    ],
    60,
    "Jenama teh dari Taiwan yang dikenali dengan logo rusa."
   ],
   [
    "%Arabica",
    [
     "arabica"
    ],
    60,
    "Jenama kopi dari Kyoto, Jepun, dengan logo simbol peratus dan reka bentuk kedai yang minimalis."
   ],
   [
    "Hailam Kopitiam",
    [
     "hailam",
     "hailam kopitiam"
    ],
    60,
    "Kopitiam gaya Hainan di Malaysia yang terkenal dengan roti bakar dan kopi."
   ],
   [
    "Pak Li Kopitiam",
    [
     "pak li",
     "pak li kopitiam"
    ],
    60,
    "Rangkaian kopitiam Malaysia yang menghidangkan sarapan dan masakan Melayu-Cina."
   ],
   [
    "Kluang Rail Coffee",
    [
     "kluang",
     "kluang rail"
    ],
    60,
    "Bermula di stesen keretapi Kluang, Johor, tempat pengembara minum kopi sambil menunggu kereta api."
   ],
   [
    "Richiamo Coffee",
    [
     "richiamo"
    ],
    60,
    "Rangkaian kedai kopi dari Malaysia."
   ],
   [
    "Presotea",
    [
     "presotea"
    ],
    60,
    "Rangkaian teh Taiwan yang membancuh teh secara espresso."
   ],
   [
    "Machi Machi",
    [
     "machi machi"
    ],
    85,
    "Jenama bubble tea Taiwan yang terkenal dengan minuman berasaskan susu."
   ],
   [
    "Sharetea",
    [
     "sharetea"
    ],
    85,
    "Rangkaian bubble tea dari Taiwan."
   ],
   [
    "Yi Fang",
    [
     "yi fang",
     "yi fang taiwan fruit",
     "yifang"
    ],
    85,
    "Rangkaian teh buah dari Taiwan."
   ],
   [
    "R&B Tea",
    [
     "r and b",
     "rb"
    ],
    85,
    "Rangkaian bubble tea dari Taiwan."
   ],
   [
    "Killiney Kopitiam",
    [
     "killiney",
     "killiney kopitiam"
    ],
    85,
    "Kopitiam dari Singapura yang terkenal dengan roti bakar kaya."
   ],
   [
    "Ya Kun Kaya Toast",
    [
     "ya kun",
     "ya kun kaya toast"
    ],
    85,
    "Rangkaian roti kaya dan kopi dari Singapura, bermula 1944."
   ],
   [
    "Hock Kee Kopitiam",
    [
     "hock kee",
     "hock kee kopitiam"
    ],
    85,
    "Rangkaian kopitiam Malaysia."
   ],
   [
    "Rotiboy",
    [
     "roti boy",
     "rotiboy"
    ],
    30,
    "Kedai roti dari Malaysia yang terkenal dengan roti bertopping kopi dan inti mentega."
   ],
   [
    "myBurgerLab",
    [
     "mbl",
     "my burger lab",
     "myburgerlab"
    ],
    30,
    "Kedai burger Malaysia yang bermula di Seapark, Petaling Jaya, terkenal dengan roti hitam."
   ],
   [
    "Dolly Dim Sum",
    [
     "dolly",
     "dolly dim sum"
    ],
    60,
    "Rangkaian restoran dim sum halal dari Malaysia."
   ],
   [
    "Go Noodle House",
    [
     "go noodle",
     "go noodle house"
    ],
    60,
    "Rangkaian kedai mi dari Malaysia yang terkenal dengan mi dalam mangkuk tanah."
   ],
   [
    "Wong Kok Char Chan Teng",
    [
     "wong kok",
     "wong kok char chan teng"
    ],
    60,
    "Rangkaian restoran gaya kafe Hong Kong yang lahir di Malaysia."
   ],
   [
    "Inside Scoop",
    [
     "inside scoop"
    ],
    60,
    "Kedai aiskrim Malaysia yang dikenali dengan perisa tempatan."
   ],
   [
    "Ali, Muthu & Ah Hock",
    [
     "ali muthu ah hock",
     "ali muthu and ah hock",
     "ali muthu dan ah hock"
    ],
    60,
    "Kafe gaya kopitiam yang menggabungkan menu Melayu, India dan Cina."
   ],
   [
    "Nyonya Colors",
    [
     "nyonya colors"
    ],
    85,
    "Rangkaian kedai kuih dan makanan Nyonya dari Malaysia."
   ],
   [
    "Little Penang Kafe",
    [
     "little penang"
    ],
    85,
    "Rangkaian kafe masakan Pulau Pinang di mall-mall Lembah Klang."
   ],
   [
    "Uncle Don's",
    [
     "uncle don s",
     "uncle dons"
    ],
    85,
    "Rangkaian restoran dan bar santai dari Malaysia."
   ],
   [
    "1901 Hot Dogs",
    [
     "1901",
     "1901 hot dogs"
    ],
    85,
    "Rangkaian kiosk hot dog dari Malaysia yang banyak di mall."
   ],
   [
    "Rasamas",
    [
     "rasamas"
    ],
    85,
    "Rangkaian restoran makanan Melayu dan mamak dari Malaysia."
   ],
   [
    "Stuff'd",
    [
     "stuff d",
     "stuffd"
    ],
    85,
    "Rangkaian kebab dan burrito dari Malaysia."
   ],
   [
    "Johnny's Restaurant",
    [
     "johnny s",
     "johnnys"
    ],
    85,
    "Rangkaian restoran stimbot dan masakan Thai dari Malaysia."
   ]
  ]
 }
}
