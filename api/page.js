// /tentang and /privasi as plain pages. Keep in step with the About dialog in src/App.jsx.
// Privasi describes only what the code actually stores (src/lib/log.js, src/lib/game.js,
// supabase/migrations/*_answer_log.sql, *_net_hash.sql, *_feedback.sql).
import { page, send } from './_html.js'

const EMAIL = 'amirhazif7711@gmail.com' // same contact as the About dialog
const UPDATED = '25 Dis 2026'

const PAGES = {
  tentang: {
    title: 'Tentang Tekalahh · Trivia harian Malaysia',
    description: 'Tekalahh ialah trivia harian percuma tentang Malaysia. 7 soalan sehari, 25 saat setiap satu, dan jawapan yang jarang dapat markah lebih tinggi.',
    body: `<h1>Tentang Tekalahh</h1>
<p class="lead">Tekalahh ialah permainan trivia harian tentang Malaysia: makanan, tempat, lagu, kartun, sejarah, jenama dan banyak lagi. Percuma, tiada akaun.</p>
<h3>Cara main</h3>
<p>Setiap hari ada 7 soalan baharu, sama untuk semua pemain. Untuk setiap soalan, anda ada 25 saat untuk menaip satu jawapan. Ejaan tak perlu tepat: Tekalahh terima salah taip yang kecil dan ejaan lain yang biasa digunakan.</p>
<ul>
<li><b>Naik:</b> berikan jawapan yang orang lain tak terfikir. Semakin jarang jawapan anda, semakin tinggi markah, dari Awam (10) hingga Satu dalam Sejuta (100). Markah anda membawa anda dari kedai mamak ke puncak Merdeka 118.</li>
<li><b>Turun:</b> sebaliknya. Mula di puncak Merdeka 118 dan berikan jawapan yang paling awam untuk turun sejauh mungkin.</li>
</ul>
<p>Set baharu keluar setiap 12 tengah malam waktu Malaysia. Soalan hari-hari lepas, bersama semua jawapan, ada di <a href="/arkib">arkib</a>.</p>
<h3>Dari mana jawapan datang?</h3>
<p>Senarai jawapan dibina daripada Wikipedia (CC BY-SA 4.0) dan sumber lain yang dipercayai, kemudian disemak secara manual. Tahap jarang setiap jawapan dianggar daripada berapa kerap orang mencarinya. Jawapan yang pemain taip tetapi belum ada dalam senarai disemak dan ditambah dari semasa ke semasa, jadi senarai makin lengkap setiap hari.</p>
<h3>Siapa di belakang Tekalahh?</h3>
<p>Tekalahh dibina oleh Cho, seorang pelajar Malaysia. Ini projek bebas, bukan milik mana-mana syarikat atau agensi kerajaan.</p>
<h3>Hubungi</h3>
<p>Ada soalan, cadangan atau jawapan yang salah? Emel <a href="mailto:${EMAIL}?subject=Tekalahh">${EMAIL}</a>, atau guna butang cadangan dalam permainan.</p>
<p><a class="cta" href="/">Main soalan hari ini</a></p>`,
  },
  privasi: {
    title: 'Dasar privasi · Tekalahh',
    description: 'Apa yang Tekalahh simpan, kenapa, dan bagaimana anda boleh padamnya.',
    body: `<h1>Dasar privasi</h1>
<p class="meta">Dikemas kini ${UPDATED}</p>
<p class="lead">Tekalahh tidak minta nama, emel atau nombor telefon, dan tiada akaun. Ini semua yang kami simpan.</p>
<h3>Dalam pelayar anda</h3>
<ul>
<li>Markah, streak, permainan hari ini dan tetapan bunyi disimpan dalam storan pelayar anda (localStorage) sahaja. Kami tidak nampak data ini.</li>
<li>Satu ID rawak dibuat oleh pelayar anda supaya kami boleh kira bilangan pemain. ID ini tidak dikaitkan dengan nama atau peranti anda.</li>
<li>Kosongkan data laman tekalahh.com dalam tetapan pelayar untuk padam semuanya.</li>
</ul>
<h3>Di pelayan kami</h3>
<ul>
<li><b>Jawapan yang anda taip</b>, betul atau salah, disimpan bersama ID rawak tadi, hari, mod, soalan dan markah. Kami gunakannya untuk menambah jawapan yang tertinggal dan mengira bilangan pemain.</li>
<li><b>Kod rangkaian:</b> untuk menyekat spam, kami simpan kod pendek yang dijana daripada alamat IP rangkaian anda (hash bergaram). Alamat IP sebenar tidak disimpan, dan kod itu tidak boleh ditukar balik kepada alamat IP.</li>
<li><b>Cadangan</b> yang anda hantar melalui borang dalam permainan disimpan untuk disemak oleh admin.</li>
</ul>
<p>Data ini disimpan di Supabase. Laman ini dihoskan di Vercel. Jawapan salah yang ditaip pemain (tanpa ID) dihantar kepada Google Gemini untuk membantu kami menyemak sama ada ia patut diterima.</p>
<h3>Iklan</h3>
<p>Jika iklan dipaparkan, ia disediakan oleh Google AdSense. Google dan rakan kongsinya menggunakan kuki untuk memaparkan iklan berdasarkan lawatan anda ke laman ini dan laman lain. Anda boleh tutup iklan berperibadi di <a href="https://adssettings.google.com">Tetapan Iklan Google</a>. Lihat juga <a href="https://policies.google.com/technologies/partner-sites">cara Google menggunakan data daripada laman yang menggunakan perkhidmatannya</a>.</p>
<h3>Hubungi</h3>
<p>Untuk sebarang soalan tentang privasi, emel <a href="mailto:${EMAIL}?subject=Privasi%20Tekalahh">${EMAIL}</a>.</p>`,
  },
}

export default function handler(req, res) {
  const key = new URL(req.url, 'https://x').searchParams.get('p')
  const p = PAGES[key]
  if (!p) return send(res, 404, page({ title: 'Tiada · Tekalahh', description: 'Halaman tiada.', path: '/', body: '<h1>Halaman tiada</h1><p><a href="/">Kembali ke Tekalahh</a></p>' }), 300)
  send(res, 200, page({ title: p.title, description: p.description, path: `/${key}`, body: p.body }), 86400)
}
