import { Outlet } from 'react-router-dom'
import Navbar from '../components/layout/Navbar'

function AppLayout() {
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main>
        <Outlet />
      </main>
    </div>
  )
}

export default AppLayout
