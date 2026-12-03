import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import type { AdminUser } from '../../types/admin'

type AdminUsersPanelProps = {
  onChanged: () => void
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  if (hours > 0) return `${hours} giờ ${remainingMinutes} phút`
  if (minutes > 0) return `${minutes} phút`
  return 'Dưới 1 phút'
}

function formatDate(value: string | null): string {
  if (!value) return 'Chưa ghi nhận'
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function getErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (
    message.includes('FunctionsFetchError') ||
    message.includes('Failed to send')
  ) {
    return 'Chưa kết nối được Edge Function quản lý user. Hãy triển khai admin-user-action trên Supabase.'
  }
  if (message.includes('admin_required'))
    return 'Tài khoản hiện tại chưa được cấp quyền admin.'
  return message || 'Không hoàn tất được thao tác. Hãy thử lại.'
}

function AdminUsersPanel({ onChanged }: AdminUsersPanelProps) {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [workingId, setWorkingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [bio, setBio] = useState('')
  const [reason, setReason] = useState('')
  const [xpDelta, setXpDelta] = useState('25')
  const [xpReason, setXpReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!supabase) {
      setError('Chưa cấu hình Supabase trong .env.local.')
      setLoading(false)
      return
    }

    let active = true
    const timer = window.setTimeout(() => {
      async function loadUsers() {
        setLoading(true)
        setError(null)
        const { data, error: queryError } = await supabase!.rpc(
          'admin_list_users',
          {
            p_search: search.trim() || null,
          },
        )
        if (!active) return
        if (queryError) {
          setError(getErrorMessage(queryError))
        } else {
          setUsers((data ?? []) as unknown as AdminUser[])
        }
        setLoading(false)
      }
      void loadUsers()
    }, 180)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [reloadKey, search])

  function startEditing(user: AdminUser) {
    setEditingId(user.user_id)
    setDisplayName(user.display_name)
    setBio(user.bio)
    setError(null)
    setNotice(null)
  }

  async function saveProfile(
    event: FormEvent<HTMLFormElement>,
    userId: string,
  ) {
    event.preventDefault()
    if (!supabase) return
    setWorkingId(userId)
    setError(null)
    setNotice(null)
    const { error: saveError } = await supabase.rpc(
      'admin_update_user_profile',
      {
        p_target_user_id: userId,
        p_display_name: displayName.trim(),
        p_bio: bio.trim(),
      },
    )
    if (saveError) {
      setError(getErrorMessage(saveError))
    } else {
      setNotice('Đã cập nhật hồ sơ người dùng.')
      setEditingId(null)
      setReloadKey((value) => value + 1)
      onChanged()
    }
    setWorkingId(null)
  }

  async function adjustXp(event: FormEvent<HTMLFormElement>, user: AdminUser) {
    event.preventDefault()
    if (!supabase) return
    const delta = Number(xpDelta)
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10000) {
      setError('XP điều chỉnh phải là số nguyên từ -10000 đến 10000 và khác 0.')
      return
    }

    setWorkingId(user.user_id)
    setError(null)
    setNotice(null)
    const { error: awardError } = await supabase.rpc('admin_award_user_xp', {
      p_target_user_id: user.user_id,
      p_delta: delta,
      p_reason: xpReason.trim(),
    })
    if (awardError) {
      setError(getErrorMessage(awardError))
    } else {
      setNotice(
        `Đã ${delta > 0 ? 'cộng' : 'điều chỉnh'} ${Math.abs(delta)} XP cho ${user.display_name || user.email || 'user'}.`,
      )
      setXpReason('')
      setReloadKey((value) => value + 1)
      onChanged()
    }
    setWorkingId(null)
  }

  async function toggleBlocked(user: AdminUser) {
    if (!supabase) return
    const nextBlocked = !user.is_blocked
    if (
      nextBlocked &&
      !window.confirm(
        `Tạm khóa ${user.display_name || user.email || 'tài khoản này'}?`,
      )
    ) {
      return
    }

    setWorkingId(user.user_id)
    setError(null)
    setNotice(null)
    const { error: functionError } = await supabase.functions.invoke(
      'admin-user-action',
      {
        body: {
          action: 'set_blocked',
          user_id: user.user_id,
          blocked: nextBlocked,
          reason: reason.trim(),
        },
      },
    )
    if (functionError) {
      setError(getErrorMessage(functionError))
    } else {
      setNotice(
        nextBlocked ? 'Đã tạm khóa tài khoản.' : 'Đã mở khóa tài khoản.',
      )
      setReason('')
      setReloadKey((value) => value + 1)
      onChanged()
    }
    setWorkingId(null)
  }

  async function deleteUser(user: AdminUser) {
    if (!supabase) return
    const identity = user.display_name || user.email || user.user_id
    if (
      !window.confirm(
        `Xóa vĩnh viễn tài khoản ${identity}? Hồ sơ và dữ liệu gắn với tài khoản sẽ bị xóa.`,
      )
    ) {
      return
    }

    setWorkingId(user.user_id)
    setError(null)
    setNotice(null)
    const { error: functionError } = await supabase.functions.invoke(
      'admin-user-action',
      { body: { action: 'delete_user', user_id: user.user_id } },
    )
    if (functionError) {
      setError(getErrorMessage(functionError))
    } else {
      setNotice(`Đã xóa tài khoản ${identity}.`)
      setReloadKey((value) => value + 1)
      onChanged()
    }
    setWorkingId(null)
  }

  return (
    <section className="admin-section" aria-labelledby="admin-users-heading">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">Tài khoản và hiệu suất</p>
          <h2 id="admin-users-heading">Quản lý user</h2>
        </div>
        <span className="admin-count-badge">Tối đa 250 tài khoản</span>
      </div>

      <label className="admin-search">
        <span aria-hidden="true">⌕</span>
        <input
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Tìm theo tên, email hoặc ID"
          value={search}
        />
      </label>

      {error && (
        <p className="admin-message is-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-message is-success" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <div className="admin-loading" role="status">
          <span className="loading-indicator" /> Đang tải user…
        </div>
      ) : users.length === 0 ? (
        <div className="admin-empty">Không tìm thấy tài khoản phù hợp.</div>
      ) : (
        <div className="admin-user-list">
          {users.map((user) => {
            const busy = workingId === user.user_id
            return (
              <article className="admin-user-card" key={user.user_id}>
                <header className="admin-user-header">
                  <div className="admin-user-avatar" aria-hidden="true">
                    {(user.display_name || user.email || '?')
                      .slice(0, 1)
                      .toLocaleUpperCase('vi-VN')}
                  </div>
                  <div className="admin-user-identity">
                    <h3>{user.display_name || 'Chưa đặt tên'}</h3>
                    <p>{user.email || 'Email không khả dụng'}</p>
                    <small>Tham gia {formatDate(user.created_at)}</small>
                  </div>
                  <span
                    className={`admin-status ${user.is_blocked ? 'is-blocked' : 'is-active'}`}
                  >
                    {user.is_blocked ? 'Đã khóa' : 'Đang hoạt động'}
                  </span>
                </header>

                {user.is_blocked && user.block_reason && (
                  <p className="admin-user-block-reason">
                    <strong>Lý do khóa:</strong> {user.block_reason}
                  </p>
                )}

                <div className="admin-metric-grid">
                  <div>
                    <strong>{formatDuration(user.total_active_seconds)}</strong>
                    <span>Thời gian dùng</span>
                  </div>
                  <div>
                    <strong>{user.posts_count}</strong>
                    <span>Bài viết</span>
                  </div>
                  <div>
                    <strong>
                      {user.likes_given} / {user.likes_received}
                    </strong>
                    <span>Like gửi / nhận</span>
                  </div>
                  <div>
                    <strong>
                      {user.shares_sent} / {user.shares_received}
                    </strong>
                    <span>Chia sẻ gửi / nhận</span>
                  </div>
                  <div>
                    <strong>
                      Cấp {user.level} · {user.xp} XP
                    </strong>
                    <span>Hồ sơ tiến trình</span>
                  </div>
                  <div>
                    <strong>{formatDate(user.last_active_at)}</strong>
                    <span>Hoạt động gần nhất</span>
                  </div>
                </div>

                <div className="admin-user-actions">
                  <button
                    className="admin-button is-secondary"
                    onClick={() => startEditing(user)}
                    type="button"
                  >
                    Sửa hồ sơ
                  </button>
                  <button
                    className={`admin-button ${user.is_blocked ? 'is-secondary' : 'is-warning'}`}
                    disabled={busy}
                    onClick={() => void toggleBlocked(user)}
                    type="button"
                  >
                    {busy
                      ? 'Đang xử lý…'
                      : user.is_blocked
                        ? 'Mở khóa'
                        : 'Tạm khóa'}
                  </button>
                  <button
                    className="admin-button is-danger"
                    disabled={busy}
                    onClick={() => void deleteUser(user)}
                    type="button"
                  >
                    Xóa user
                  </button>
                </div>

                {editingId === user.user_id && (
                  <form
                    className="admin-inline-form"
                    onSubmit={(event) => void saveProfile(event, user.user_id)}
                  >
                    <div className="admin-form-heading">
                      <h4>Chỉnh sửa hồ sơ</h4>
                      <button
                        aria-label="Đóng chỉnh sửa"
                        className="admin-icon-button"
                        onClick={() => setEditingId(null)}
                        type="button"
                      >
                        ×
                      </button>
                    </div>
                    <label>
                      Tên hiển thị
                      <input
                        maxLength={80}
                        onChange={(event) => setDisplayName(event.target.value)}
                        required
                        value={displayName}
                      />
                    </label>
                    <label>
                      Giới thiệu
                      <textarea
                        maxLength={280}
                        onChange={(event) => setBio(event.target.value)}
                        rows={3}
                        value={bio}
                      />
                    </label>
                    <button
                      className="admin-button is-primary"
                      disabled={busy}
                      type="submit"
                    >
                      Lưu hồ sơ
                    </button>
                  </form>
                )}

                <form
                  className="admin-inline-form admin-xp-form"
                  onSubmit={(event) => void adjustXp(event, user)}
                >
                  <h4>Điều chỉnh XP</h4>
                  <div className="admin-form-row">
                    <label>
                      XP + / −
                      <input
                        max={10000}
                        min={-10000}
                        onChange={(event) => setXpDelta(event.target.value)}
                        type="number"
                        value={xpDelta}
                      />
                    </label>
                    <label>
                      Lý do
                      <input
                        maxLength={500}
                        onChange={(event) => setXpReason(event.target.value)}
                        placeholder="Ví dụ: thưởng sự kiện"
                        value={xpReason}
                      />
                    </label>
                    <button
                      className="admin-button is-primary"
                      disabled={busy}
                      type="submit"
                    >
                      Cập nhật XP
                    </button>
                  </div>
                </form>

                {!user.is_blocked && (
                  <label className="admin-reason-field">
                    Lý do khóa (nếu cần)
                    <input
                      maxLength={500}
                      onChange={(event) => setReason(event.target.value)}
                      placeholder="Ghi chú nội bộ"
                      value={reason}
                    />
                  </label>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default AdminUsersPanel
