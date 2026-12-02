import { Link, Route, Routes } from 'react-router'
import HomePage from './pages/HomePage'
import MapPage from './pages/MapPage'
import NotFoundPage from './pages/NotFoundPage'

function App() {
  return (
    <div className="min-h-svh bg-[#f8f6f3] text-[#332c2a]">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link className="text-lg font-semibold tracking-tight" to="/">
          Anh và Em <span aria-hidden="true">♡</span>
        </Link>
        <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-[#82736d]">
          Kết nối riêng tư
        </span>
      </header>
      <main className="mx-auto w-full max-w-5xl px-5 pb-16 sm:px-8">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </div>
  )
}

export default App
