// Drawn icons (no emoji). Road-sign arrow follows the JKR shape: thick shaft, wide flat head.

export function SignArrow({ dir = 'up', size = 28, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
      style={dir === 'down' ? { transform: 'rotate(180deg)' } : undefined}>
      <path d="M12 2.5 3 12h5.6v9.5h6.8V12H21z" fill="currentColor" />
    </svg>
  )
}

// The Tekalahh mark: green guide sign with a white T (same as public/favicon.svg).
export function LogoMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <rect x="2" y="2" width="60" height="60" rx="12" fill="#00693e" />
      <rect x="7" y="7" width="50" height="50" rx="8" fill="none" stroke="#fff" strokeWidth="3" />
      <rect x="17" y="17" width="30" height="8" fill="#fff" />
      <rect x="28" y="17" width="8" height="30" fill="#fff" />
    </svg>
  )
}

export function Sound({ on, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
      {on ? (
        <>
          <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
          <path d="M18.3 6.4a8 8 0 0 1 0 11.2" />
        </>
      ) : (
        <path d="m16 9.5 5 5m0-5-5 5" />
      )}
    </svg>
  )
}

export function Music({ on, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 17.5V5.5l10-2v12" />
      <circle cx="6.5" cy="17.5" r="2.5" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="15.5" r="2.5" fill="currentColor" stroke="none" />
      {!on && <path d="m3.5 3.5 17 17" />}
    </svg>
  )
}

export function Share({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 13v6.5h14V13" />
    </svg>
  )
}

export function Mail({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.5 7 8.5 6.5L20.5 7" />
    </svg>
  )
}
