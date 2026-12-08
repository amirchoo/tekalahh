import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/overpass'
import './index.css'
import App from './App.jsx'

const root = createRoot(document.getElementById('root'))
const render = (Page) => root.render(<StrictMode><Page /></StrictMode>)

// /admin exists only under `npm run dev`; in a production build this branch is dead code
// and the admin page is not bundled at all.
if (import.meta.env.DEV && location.pathname.startsWith('/admin')) {
  import('./Admin.jsx').then((m) => render(m.default))
} else {
  render(App)
}
