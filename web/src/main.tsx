import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import AuthProvider from './features/auth/AuthProvider'
import './index.css'
import { routes } from './routes/routes'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root')
createRoot(root).render(
  <StrictMode>
    <AuthProvider><RouterProvider router={createBrowserRouter(routes)} /></AuthProvider>
  </StrictMode>,
)
