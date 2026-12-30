import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/overpass'
import './index.css'
import App from './App.jsx'
import { ambience } from './lib/sfx.js'
import { resetForEpoch } from './lib/game.js'
import { trackArrival } from './lib/log.js'

const root = createRoot(document.getElementById('root'))
const render = (Page) => root.render(<StrictMode><Page /></StrictMode>)

// /admin is its own lazy chunk, so players never download it (or the Supabase client it uses).
// It asks admins to sign in; RLS in Supabase decides what they can read and write.
if (location.pathname.startsWith('/admin')) {
  import('./Admin.jsx').then((m) => render(m.default))
} else {
  trackArrival() // before anything makes the player id: tells new players from returning ones
  resetForEpoch() // before App reads today's saves
  ambience.init()
  render(App)
}
