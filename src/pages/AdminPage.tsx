import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import AdminMissionsPanel from '../components/admin/AdminMissionsPanel'
import AdminReportsPanel from '../components/admin/AdminReportsPanel'
import AdminUsersPanel from '../components/admin/AdminUsersPanel'
import { supabase } from '../lib/supabase'
import type { AdminOverview } from '../types/admin'
import '../admin.css'

type AdminTab = 'overview' | 'users' | 'reports' | 'tasks'

const emptyOverview: AdminOverview = {
  active_last_24h: 0,
  blocked_users: 0,
  pending_reports: 0,
  total_likes: 0,
  total_missions: 0,
  total_posts: 0,
  total_users: 0,
}

function AdminPage() {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [overview, setOverview] = useState<AdminOverview>(emptyOverview)
  const [tab, setTab] = useState<AdminTab>('overview')
  const [loading, setLoading] = useState(true)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const refreshOverview = useCallback(() => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let active = true

    async function checkAdmin() {
      if (!supabase) {
        setError('Chưa cấu hình Supabase trong .env.local.')
        setIsAdmin(false)
        setLoading(false)
        return
      }

      setLoading(true)
      setError(null)
      const { data: allowed, error: checkError } =
        await supabase.rpc('admin_is_admin')
      if (!active) return
      if (checkError) {
        setError(
          'Chưa cài đặt bảng quản trị. Hãy chạy migration 20261203000200_admin_console.sql trong Supabase SQL Editor.',
        )
        setIsAdmin(false)
        setLoading(false)
        return
      }
      setIsAdmin(Boolean(allowed))
      setLoading(false)
    }

    void checkAdmin()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!isAdmin || !supabase) return
    let active = true
    async function loadOverview() {
      setOverviewLoading(true)
      const { data, error: overviewError } =
        await supabase!.rpc('admin_get_overview')
      if (!active) return
      if (overviewError) {
        setError('Không tải được số liệu tổng quan. Hãy thử tải lại.')
      } else {
        setError(null)
        setOverview({ ...emptyOverview, ...(data as Partial<AdminOverview>) })
      }
      setOverviewLoading(false)
    }
    void loadOverview()
    return () => {
      active = false
    }
  }, [isAdmin, reloadKey])

  if (loading) {
    return (
      <div className="admin-gate" role="status">
        <span className="loading-indicator" /> Đang kiểm tra quyền quản trị…
      </div>
    )
  }

  if (!isAdmin) {
    return (
      <section className="admin-gate">
        <div className="admin-denied-card">
          <span aria-hidden="true">⌑</span>
          <p className="admin-eyebrow">Khu vực giới hạn</p>
          <h1>Chưa có quyền quản trị</h1>
          <p>
            {error ||
              'Tài khoản này chưa được cấp quyền admin. Hãy đăng nhập bằng tài khoản quản trị.'}
          </p>
          <Link className="admin-button is-primary" to="/profile">
            Quay lại trang cá nhân
          </Link>
        </div>
      </section>
    )
  }

  const metrics = [
    {
      label: 'Tổng tài khoản',
      value: overview.total_users.toLocaleString('vi-VN'),
      icon: '◉',
    },
    {
      label: 'Hoạt động 24 giờ',
      value: overview.active_last_24h.toLocaleString('vi-VN'),
      icon: '◷',
    },
    {
      label: 'Bài viết',
      value: overview.total_posts.toLocaleString('vi-VN'),
      icon: '▤',
    },
    {
      label: 'Lượt thích',
      value: overview.total_likes.toLocaleString('vi-VN'),
      icon: '♡',
    },
    {
      label: 'Báo cáo chờ xử lý',
      value: overview.pending_reports.toLocaleString('vi-VN'),
      icon: '⚑',
    },
    {
      label: 'Nhiệm vụ đang mở',
      value: overview.total_missions.toLocaleString('vi-VN'),
      icon: '✳',
    },
  ]

  return (
    <section className="admin-page">
      <header className="admin-topbar">
        <div className="admin-topbar-copy">
          <p className="admin-eyebrow">Anh và Em · Quản trị</p>
          <h1>Trung tâm điều hành</h1>
        </div>
        <Link className="admin-back-link" to="/profile">
          ← <span>Về ứng dụng</span>
        </Link>
      </header>

      <div className="admin-welcome-card">
        <div>
          <p className="admin-eyebrow">Không gian quản trị</p>
          <h2>Theo dõi cộng đồng và nội dung</h2>
          <p>
            Quản lý tài khoản, xem xét báo cáo và tạo nhiệm vụ trong một nơi.
          </p>
        </div>
        <div aria-hidden="true" className="admin-welcome-art">
          <span>✦</span>
          <span>♡</span>
        </div>
      </div>

      {error && (
        <p className="admin-message is-error" role="alert">
          {error}
        </p>
      )}

      <nav aria-label="Mục quản trị" className="admin-tabs">
        {(
          [
            ['overview', 'Tổng quan'],
            ['users', 'Người dùng'],
            ['reports', 'Báo cáo'],
            ['tasks', 'Nhiệm vụ'],
          ] as const
        ).map(([key, label]) => (
          <button
            aria-current={tab === key ? 'page' : undefined}
            className={tab === key ? 'is-active' : ''}
            key={key}
            onClick={() => setTab(key)}
            type="button"
          >
            {label}
            {key === 'reports' && overview.pending_reports > 0 && (
              <span>{overview.pending_reports}</span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <section
          className="admin-section"
          aria-labelledby="admin-overview-heading"
        >
          <div className="admin-section-heading">
            <div>
              <p className="admin-eyebrow">Tình hình hiện tại</p>
              <h2 id="admin-overview-heading">Tổng quan ứng dụng</h2>
            </div>
            <button
              className="admin-button is-secondary"
              disabled={overviewLoading}
              onClick={refreshOverview}
              type="button"
            >
              {overviewLoading ? 'Đang cập nhật…' : 'Làm mới'}
            </button>
          </div>
          <div className="admin-overview-grid">
            {metrics.map((metric) => (
              <article className="admin-overview-card" key={metric.label}>
                <span aria-hidden="true">{metric.icon}</span>
                <p>{metric.label}</p>
                <strong>{metric.value}</strong>
              </article>
            ))}
          </div>
          <div className="admin-overview-note">
            <h3>Thao tác nhanh</h3>
            <button onClick={() => setTab('users')} type="button">
              Xem hiệu suất user <span>→</span>
            </button>
            <button onClick={() => setTab('reports')} type="button">
              Kiểm duyệt bài viết <span>→</span>
            </button>
            <button onClick={() => setTab('tasks')} type="button">
              Tạo nhiệm vụ mới <span>→</span>
            </button>
            <p>
              Thời gian sử dụng là số giây app ở trạng thái đang mở; số liệu bắt
              đầu được ghi sau khi cài migration quản trị.
            </p>
          </div>
          <p className="admin-blocked-note">
            Đang có {overview.blocked_users} tài khoản bị khóa.
          </p>
        </section>
      )}
      {tab === 'users' && <AdminUsersPanel onChanged={refreshOverview} />}
      {tab === 'reports' && <AdminReportsPanel onChanged={refreshOverview} />}
      {tab === 'tasks' && <AdminMissionsPanel onChanged={refreshOverview} />}
    </section>
  )
}

export default AdminPage
