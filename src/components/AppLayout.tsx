import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'
import useAuth from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import BottomTabBar from './BottomTabBar'

function AppLayout() {
  const { user } = useAuth()
  const location = useLocation()
  const shellRef = useRef<HTMLDivElement>(null)
  const isChatThread = /^\/chat\/[^/]+/.test(location.pathname)
  const isAdminRoute = location.pathname.startsWith('/admin')

  useEffect(() => {
    if (!supabase || !user?.id) return

    let checkpoint = performance.now()
    const flushActivity = (allowHidden = false) => {
      const now = performance.now()
      const activeSeconds = Math.min(
        75,
        Math.max(0, Math.floor((now - checkpoint) / 1000)),
      )
      checkpoint = now
      if (
        activeSeconds > 0 &&
        (allowHidden || document.visibilityState === 'visible')
      ) {
        void supabase.rpc('record_app_activity', {
          p_active_seconds: activeSeconds,
        })
      }
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushActivity(true)
      else checkpoint = performance.now()
    }
    const interval = window.setInterval(flushActivity, 60_000)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      flushActivity()
    }
  }, [user?.id])

  useEffect(() => {
    if (!isChatThread || !shellRef.current) return

    const shell = shellRef.current
    const viewport = window.visualViewport
    const updateViewport = () => {
      if (!viewport) return
      shell.style.setProperty('--chat-visual-height', `${viewport.height}px`)
      shell.style.setProperty('--chat-visual-offset', `${viewport.offsetTop}px`)
    }

    updateViewport()
    viewport?.addEventListener('resize', updateViewport)
    viewport?.addEventListener('scroll', updateViewport)

    return () => {
      viewport?.removeEventListener('resize', updateViewport)
      viewport?.removeEventListener('scroll', updateViewport)
      shell.style.removeProperty('--chat-visual-height')
      shell.style.removeProperty('--chat-visual-offset')
    }
  }, [isChatThread])

  return (
    <div
      className={`app-shell${isChatThread ? ' app-shell-chat-thread' : ''}`}
      ref={shellRef}
    >
      {!isChatThread && (
        <header className="app-header">
          <div className="brand-lockup">
            <span aria-hidden="true" className="brand-mark">
              ♡
            </span>
            <span className="brand-name">Anh và Em</span>
          </div>
        </header>
      )}

      <main
        className={`app-main${isChatThread ? ' app-main-chat-thread' : ''}`}
      >
        <Outlet />
      </main>

      {!isChatThread && !isAdminRoute && <BottomTabBar />}
    </div>
  )
}

export default AppLayout
