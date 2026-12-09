"""Stesen check vs the open network (2026-12-09): LRT3 Shah Alam Line opened 29 Jun 2026 with 20
stations; 5 deferred (Tropicana, Temasya, Raja Muda, Bukit Raja, Bandar Botanik) and 3 never-opened
Putrajaya Line stations removed. BRT Sunway left out (not LRT/MRT/Monorel).
Merge: python3 scripts/merge_additions.py additions_stesen
"""

ADD = {'stesen': {'remove': ['Stesen LRT Tropicana',
                       'Stesen LRT Temasya',
                       'Stesen LRT Raja Muda',
                       'Stesen LRT Bukit Raja Selatan',
                       'Stesen LRT Bandar Botanik',
                       'Stesen MRT Bandar Malaysia Utara',
                       'Stesen MRT Taman Universiti',
                       'Stesen MRT Taman Teknologi',
                       'Kompleks Sukan Shah Alam'],
            'alias': {},
            'add': [('Stesen LRT Stadium Shah Alam',
                     ['Stadium Shah Alam', 'SA10', 'Kompleks Sukan Shah Alam'],
                     85,
                     'Stesen ni dekat Stadium Shah Alam. Dalam senarai lama dia ditulis Kompleks Sukan Shah '
                     'Alam, tapi nama stesen sebenar Stadium Shah Alam.'),
                    ('Stesen MRT Putrajaya Sentral',
                     ['Putrajaya Sentral', 'PY41'],
                     85,
                     'Putrajaya Sentral ialah stesen terakhir MRT Laluan Putrajaya, dibuka fasa 2 pada 16 '
                     'Mac 2023.')]}}
