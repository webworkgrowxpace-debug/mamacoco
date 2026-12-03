import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/base.css'
import './styles/ui.css'
import { App } from './App'
import './styles/themes.css'
import { applyTheme, currentTheme } from './lib/theme'

applyTheme(currentTheme())

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
