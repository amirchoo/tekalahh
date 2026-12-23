// Arkib: past days, play only (Cho, 2026-12-23). Nothing is saved, logged or counted.
//
// Days 1-11 are frozen from answer_log: for each day and mode, the 7-question lineup most players
// actually played, in the order they played it (matches the schedule pins for days 5-11). The old
// picker could reshuffle a day after a publish, so recomputing these days today would not give
// what players saw (day 1 Naik and day 10 had two lineups; the bigger one is kept here).
// Later days use the live picker, which matches as long as nothing reshuffled them.
import { ACTIVE_MODES, promptsForDay, todayNumber } from './game'

const FROZEN = {
  1: { naik: 'pakaian,manual-kenduri,snek,manual-sbp,mall-kuala-lumpur,penyanyi,tarian', turun: 'realiti,menteri,kecantikan,muzium,stesen-ktm,skuasy,badminton' },
  2: { naik: 'kawasan-kl,manual-mamak,lagu-siti,mee,senjata,zoo,drama', turun: 'olimpik,menteribesar,perayaan,agensi-penguatkuasa,gelaran,ikan,bunga' },
  3: { naik: 'sambal,manual-kuihraya,seram,jalan-kl,pramlee,agensi-kerajaan,tasik', turun: 'biasiswa,permainan,kicap-sos,peristiwa,stesen,akhbar,kain' },
  4: { naik: 'kuih,bantuan,manis,pantai,hospital,zoo,etnik', turun: 'app,artis,kartun-ejenali,pasukan,bas,pulau,kerajaan-lama' },
  5: { naik: 'politik,lagu-ajl,haiwan,sungai,buah,airport,kereta', turun: 'parti,kumpulan,airport,masjid,pasaraya,parlimen,brand' },
  6: { naik: 'brand,filem,manual-slang,gunung,lauk,glc,pelancongan', turun: 'kelabbola,pantai,politik,stesen-ktm,bank,daerah,gelaran' },
  7: { naik: 'kartun,bola,daerah,nasi,hantu,tokoh,kementerian', turun: 'alatmuzik,haiwan,tokoh,bola,rnr,kota,ulam' },
  8: { naik: 'parlimen,lagu-raya,kumpulan,ulam,airterjun,panggilan,lebuhraya', turun: 'kementerian,stesen-ktm,bas,rempah,politik,kawasan-parlimen,pulau' },
  9: { naik: 'saluran-tv,pasaraya,gua,makanan-borneo,kota,uni,masjid', turun: 'ulam,makanan-borneo,tasik,lauk,motosikal,bantuan,lebuhraya' },
  10: { naik: 'kartun-boboiboy,pengarah-filem,kelabbola,taman-negara,rempah,alatmuzik,mrsm', turun: 'agensi-penguatkuasa,menteri,bahasa,parti,airterjun,kementerian,olimpik' },
  11: { naik: 'parti,lagu-rakyat,radio,pramlee-lagu,bahasa,motosikal,stadium', turun: 'daerah,pasaraya,pantai,restoran,ikan,pelancongan,muzium' },
}

// Past days, newest first. Today is never in the archive.
export function archiveDays(today = todayNumber()) {
  const out = []
  for (let d = today - 1; d >= 1; d--) out.push(d)
  return out
}

// A past day's questions for a mode; anything no longer playable is left out.
export function archiveLineup(plan, day, mode) {
  if (!ACTIVE_MODES.includes(mode)) return []
  const ok = new Set(plan.playable)
  const frozen = FROZEN[day]?.[mode]
  const ids = frozen ? frozen.split(',') : promptsForDay(plan, day, mode)
  return ids.filter((id) => ok.has(id))
}
