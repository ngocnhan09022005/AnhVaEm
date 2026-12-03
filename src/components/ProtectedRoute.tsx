import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { supabase } from '../lib/supabase'
import useAuth from '../hooks/useAuth'
import { useEffect, useState } from 'react'

function ProtectedRoute() {
  const { loading, signOut, user } = useAuth()
  const location = useLocation()
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (!user?.id || !supabase) {
      setBlocked(false)
      return
    }
    let active = true
    async function checkBlockStatus() {
      const { data, error } = await supabase!.rpc('current_user_is_blocked')
      if (!active || error || data !== true) return
      setBlocked(true)
      try {
        await signOut()
      } catch {
        // RLS still denies requests when the Auth sign-out call is unavailable.
      }
    }
    void checkBlockStatus()
    return () => {
      active = false
    }
  }, [signOut, user?.id])

  if (loading) {
    return (
      <div aria-live="polite" className="session-loading" role="status">
        <span className="loading-indicator" />
        <span>Đang kiểm tra phiên đăng nhập…</span>
      </div>
    )
  }

  if (blocked) {
    return (
      <div className="session-loading">
        <section className="admin-denied-card">
          <span aria-hidden="true">!</span>
          <p className="admin-eyebrow">Tài khoản bị tạm khóa</p>
          <h1>Không thể tiếp tục sử dụng ứng dụng</h1>
          <p>
            Quản trị viên đã giới hạn quyền truy cập tài khoản này. Nếu cần xem
            xét lại, hãy liên hệ đội ngũ quản trị.
          </p>
          <Link className="admin-button is-primary" to="/login">
            Quay lại đăng nhập
          </Link>
        </section>
      </div>
    )
  }

  if (!user) {
    return <Navigate replace state={{ from: location }} to="/login" />
  }

  return <Outlet />
}

export default ProtectedRoute
