import { useEffect, useRef } from 'react'

// AdSense manual ad units. Make each one in AdSense > Ads > By ad unit > Display ads,
// then paste its data-ad-slot number here. An empty slot renders nothing.
const CLIENT = 'ca-pub-6742850526123350'
export const AD_SLOTS = {
  play: '2151848476',   // fixed banner under the HUD while playing (320x50 phone, 728x90 desktop)
  result: '2372561516', // responsive unit on the results screen
}

// One <ins> per mount: AdSense fills it once. Keep it mounted for the whole screen rather than
// re-mounting it per question, which would count as refreshing the ad.
export default function Ad({ slot, kind }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!slot || !ref.current || ref.current.dataset.adsbygoogleStatus) return
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}) } catch { /* blocked or not loaded */ }
  }, [slot])
  if (!slot) return null
  const responsive = kind === 'result'
  return (
    <aside className={`ad ad-${kind}`} aria-label="Iklan">
      <span className="ad-label">Iklan</span>
      <ins
        ref={ref}
        className="adsbygoogle"
        style={{ display: 'block' }}
        data-ad-client={CLIENT}
        data-ad-slot={slot}
        {...(responsive ? { 'data-ad-format': 'auto', 'data-full-width-responsive': 'true' } : {})}
      />
    </aside>
  )
}
