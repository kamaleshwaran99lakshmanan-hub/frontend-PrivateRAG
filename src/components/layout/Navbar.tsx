import { Link } from 'react-router-dom'
import { useHealth } from '../../lib/useDocuments'
import Logo from './Logo'

function Navbar() {
  const health = useHealth()
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
        <Link to="/dashboard" aria-label="SecureRAG dashboard">
          <Logo />
        </Link>
        {health?.llm.configured && (
          <p className="min-w-0 truncate text-sm text-slate-500" title={health.llm.provider ?? undefined}>
            Model: <span className="font-medium text-slate-700">{health.llm.model}</span>
          </p>
        )}
      </nav>
    </header>
  )
}

export default Navbar
