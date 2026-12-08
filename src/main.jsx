import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/overpass'
import './index.css'
import App from './App.jsx'

const root = createRoot(document.getElementById('root'))
const render = (Page) => root.render(<StrictMode><Page /></StrictMode>)

// /admin is its own lazy chunk, so players never download it. On the live site it asks for the
// admin password, and everything it reads or writes goes through api/admin/*, which checks it.
if (location.pathname.startsWith('/admin')) {
  import('./Admin.jsx').then((m) => render(m.default))
} else {
  render(App)
}
