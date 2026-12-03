import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import useAuth from '../hooks/useAuth'
import { supabase } from '../lib/supabase'

type ConnectionRow = {
  addressee_id: string
  created_at: string
  id: string
  requester_id: string
  status: 'accepted' | 'pending'
}

type ContactProfile = {
  display_name: string
  id: string
}

type ConnectionAction = 'accept' | 'decline' | 'cancel'
const CONNECTION_ID_PATTERN = /^[A-Z0-9]{6,20}$/

function getConnectionErrorMessage(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : ''
  const message = error instanceof Error ? error.message.toLowerCase() : ''

  if (code === '23505' || message.includes('duplicate key')) {
    return 'Lời mời kết nối này đã tồn tại.'
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'Không thể kết nối máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  }
  return 'Không thể hoàn tất thao tác kết nối. Vui lòng thử lại.'
}

function getShortMemberId(userId: string): string {
  return userId.slice(0, 8).toUpperCase()
}

function ConnectionsPage() {
  const { user } = useAuth()
  const userId = user?.id
  const [inviteCode, setInviteCode] = useState('')
  const [inviteCodeInput, setInviteCodeInput] = useState('')
  const [inviteCodeDraft, setInviteCodeDraft] = useState('')
  const [connections, setConnections] = useState<ConnectionRow[]>([])
  const [contacts, setContacts] = useState<Map<string, ContactProfile>>(
    new Map(),
  )
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [updatingInviteCode, setUpdatingInviteCode] = useState(false)
  const [busyConnectionId, setBusyConnectionId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true

    async function loadConnections() {
      if (!supabase || !userId) {
        setLoadError('Không thể tải kết nối. Hãy kiểm tra cấu hình Supabase.')
        setLoading(false)
        return
      }

      setLoading(true)
      setLoadError(null)

      try {
        const [profileResult, outgoingResult, incomingResult] =
          await Promise.all([
            supabase
              .from('profiles')
              .select('invite_code')
              .eq('id', userId)
              .single(),
            supabase
              .from('connections')
              .select('id, requester_id, addressee_id, status, created_at')
              .eq('requester_id', userId)
              .order('created_at', { ascending: false }),
            supabase
              .from('connections')
              .select('id, requester_id, addressee_id, status, created_at')
              .eq('addressee_id', userId)
              .order('created_at', { ascending: false }),
          ])

        if (profileResult.error) throw profileResult.error
        if (outgoingResult.error) throw outgoingResult.error
        if (incomingResult.error) throw incomingResult.error

        const outgoing = (outgoingResult.data ??
          []) as unknown as ConnectionRow[]
        const incoming = (incomingResult.data ??
          []) as unknown as ConnectionRow[]
        const allConnections = [...outgoing, ...incoming]
        const acceptedContactIds = allConnections
          .filter((connection) => connection.status === 'accepted')
          .map((connection) =>
            connection.requester_id === userId
              ? connection.addressee_id
              : connection.requester_id,
          )

        let contactProfiles: ContactProfile[] = []
        if (acceptedContactIds.length > 0) {
          const { data, error } = await supabase
            .from('profiles')
            .select('id, display_name')
            .in('id', acceptedContactIds)

          if (error) throw error
          contactProfiles = (data ?? []) as unknown as ContactProfile[]
        }

        if (!active) return
        setInviteCode(
          (profileResult.data as unknown as { invite_code: string })
            .invite_code,
        )
        setInviteCodeDraft(
          (profileResult.data as unknown as { invite_code: string })
            .invite_code,
        )
        setConnections(allConnections)
        setContacts(
          new Map(contactProfiles.map((profile) => [profile.id, profile])),
        )
      } catch {
        if (active) {
          setLoadError(
            'Không tải được danh sách kết nối. Hãy chạy các migration Supabase theo thứ tự.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadConnections()
    return () => {
      active = false
    }
  }, [reloadToken, userId])

  const incomingRequests = useMemo(
    () =>
      connections.filter(
        (connection) =>
          connection.status === 'pending' && connection.addressee_id === userId,
      ),
    [connections, userId],
  )
  const outgoingRequests = useMemo(
    () =>
      connections.filter(
        (connection) =>
          connection.status === 'pending' && connection.requester_id === userId,
      ),
    [connections, userId],
  )
  const acceptedConnections = useMemo(
    () => connections.filter((connection) => connection.status === 'accepted'),
    [connections],
  )

  async function handleSendInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setActionError(null)
    setNotice(null)

    const code = inviteCodeInput.trim().toUpperCase()
    if (!CONNECTION_ID_PATTERN.test(code)) {
      setActionError('ID kết nối cần gồm 6–20 chữ cái tiếng Anh hoặc chữ số.')
      return
    }
    if (code === inviteCode) {
      setActionError('Đây là mã mời của chính bạn.')
      return
    }
    if (!supabase || !userId) {
      setActionError('Bạn cần đăng nhập để gửi lời mời.')
      return
    }

    setSending(true)
    try {
      const { data: targetUserId, error: lookupError } = await supabase.rpc(
        'resolve_invite_code',
        { p_code: code },
      )
      if (lookupError) throw lookupError
      if (typeof targetUserId !== 'string') {
        setActionError('Không tìm thấy mã mời này.')
        return
      }

      const [outgoingResult, incomingResult] = await Promise.all([
        supabase
          .from('connections')
          .select('id, status')
          .eq('requester_id', userId)
          .eq('addressee_id', targetUserId)
          .maybeSingle(),
        supabase
          .from('connections')
          .select('id, status')
          .eq('requester_id', targetUserId)
          .eq('addressee_id', userId)
          .maybeSingle(),
      ])
      if (outgoingResult.error) throw outgoingResult.error
      if (incomingResult.error) throw incomingResult.error

      const existing = outgoingResult.data ?? incomingResult.data
      if (existing?.status === 'accepted') {
        setActionError('Hai bạn đã kết nối với nhau rồi.')
        return
      }
      if (existing?.status === 'pending') {
        setActionError(
          outgoingResult.data
            ? 'Lời mời đã được gửi và đang chờ phản hồi.'
            : 'Người này đã gửi lời mời cho bạn. Hãy xử lý trong mục lời mời đến.',
        )
        return
      }

      const { error: insertError } = await supabase.from('connections').insert({
        requester_id: userId,
        addressee_id: targetUserId,
      })
      if (insertError) throw insertError

      setInviteCodeInput('')
      setNotice('Đã gửi lời mời kết nối.')
      setReloadToken((current) => current + 1)
    } catch (error) {
      setActionError(getConnectionErrorMessage(error))
    } finally {
      setSending(false)
    }
  }

  async function handleUpdateInviteCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setActionError(null)
    setNotice(null)

    const nextCode = inviteCodeDraft.trim().toUpperCase()
    if (!CONNECTION_ID_PATTERN.test(nextCode)) {
      setActionError('ID cần gồm 6–20 chữ cái tiếng Anh hoặc chữ số.')
      return
    }
    if (nextCode === inviteCode) {
      setActionError('ID này đang được dùng rồi.')
      return
    }
    if (!supabase || !userId) {
      setActionError('Bạn cần đăng nhập để cập nhật ID.')
      return
    }

    setUpdatingInviteCode(true)
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({ invite_code: nextCode })
        .eq('id', userId)
        .select('invite_code')
        .single()

      if (error) throw error
      const savedCode = (data as unknown as { invite_code: string }).invite_code
      setInviteCode(savedCode)
      setInviteCodeDraft(savedCode)
      setNotice('Đã cập nhật ID kết nối của bạn.')
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String(error.code)
          : ''
      const message = error instanceof Error ? error.message.toLowerCase() : ''
      setActionError(
        code === '23505' || message.includes('duplicate key')
          ? 'ID này đã được người khác sử dụng. Hãy chọn ID khác.'
          : code === '42501' || code === '42703' || code === '23514'
            ? 'Chưa áp dụng migration ID kết nối trên Supabase. Hãy chạy file migration mới nhất.'
            : getConnectionErrorMessage(error),
      )
    } finally {
      setUpdatingInviteCode(false)
    }
  }

  async function handleRequestAction(
    connection: ConnectionRow,
    action: ConnectionAction,
  ) {
    if (!supabase || !userId) return
    setBusyConnectionId(connection.id)
    setActionError(null)
    setNotice(null)

    try {
      if (action === 'accept') {
        const { error } = await supabase
          .from('connections')
          .update({ status: 'accepted' })
          .eq('id', connection.id)
        if (error) throw error
        setNotice('Đã chấp nhận lời mời kết nối.')
      } else {
        const { error } = await supabase
          .from('connections')
          .delete()
          .eq('id', connection.id)
        if (error) throw error
        setNotice(
          action === 'decline'
            ? 'Đã từ chối lời mời kết nối.'
            : 'Đã hủy lời mời đang chờ.',
        )
      }

      setReloadToken((current) => current + 1)
    } catch (error) {
      setActionError(getConnectionErrorMessage(error))
    } finally {
      setBusyConnectionId(null)
    }
  }

  async function handleCopyInviteCode() {
    if (!inviteCode) return
    setActionError(null)
    setNotice(null)
    try {
      await navigator.clipboard.writeText(inviteCode)
      setNotice('Đã sao chép ID kết nối.')
    } catch {
      setActionError('Không sao chép được. Hãy chọn mã và sao chép thủ công.')
    }
  }

  function getContactName(connection: ConnectionRow): string {
    const contactId =
      connection.requester_id === userId
        ? connection.addressee_id
        : connection.requester_id
    const contact = contacts.get(contactId)
    return (
      contact?.display_name.trim() ||
      `Thành viên ${getShortMemberId(contactId)}`
    )
  }

  return (
    <section className="connections-page">
      <Link className="connections-back-link" to="/profile">
        ← Về trang cá nhân
      </Link>
      <header className="connections-heading">
        <p className="page-eyebrow">Ở gần nhau hơn</p>
        <h1 className="page-title">Kết nối</h1>
        <p className="page-description">
          Chia sẻ ID kết nối với bạn bè hoặc nhập ID của họ để gửi lời mời.
        </p>
      </header>

      {notice && (
        <p className="profile-message profile-message-success" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="profile-message profile-message-error" role="alert">
          {actionError}
        </p>
      )}
      {loadError && (
        <div className="profile-message profile-message-error" role="alert">
          <span>{loadError}</span>
          <button
            className="profile-retry-button"
            onClick={() => setReloadToken((current) => current + 1)}
            type="button"
          >
            Thử lại
          </button>
        </div>
      )}

      <div className="connections-grid">
        <article className="profile-card invite-code-card">
          <div>
            <p className="profile-card-eyebrow">ID kết nối của bạn</p>
            <p className="invite-code-help">
              Bạn bè nhập ID này để gửi lời mời. ID gồm 6–20 chữ cái hoặc chữ
              số.
            </p>
          </div>
          <div className="invite-code-row">
            <code className="invite-code-value">
              {loading ? 'Đang tải…' : inviteCode || 'Chưa có ID'}
            </code>
            <button
              className="invite-copy-button"
              disabled={!inviteCode || loading}
              onClick={() => void handleCopyInviteCode()}
              type="button"
            >
              Sao chép
            </button>
          </div>
          <form
            className="invite-form"
            noValidate
            onSubmit={(event) => void handleUpdateInviteCode(event)}
          >
            <label className="profile-field" htmlFor="own-connection-id">
              <span>Đổi ID kết nối</span>
              <input
                autoCapitalize="characters"
                autoComplete="off"
                className="profile-input invite-code-input"
                id="own-connection-id"
                maxLength={20}
                onChange={(event) => {
                  setInviteCodeDraft(
                    event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                  )
                  setActionError(null)
                }}
                placeholder="Ví dụ: NHAN2026"
                value={inviteCodeDraft}
              />
            </label>
            <button
              className="profile-save-button"
              disabled={
                updatingInviteCode ||
                loading ||
                inviteCodeDraft.trim().toUpperCase() === inviteCode
              }
              type="submit"
            >
              {updatingInviteCode ? 'Đang cập nhật…' : 'Cập nhật ID'}
            </button>
          </form>
        </article>

        <article className="profile-card invite-form-card">
          <div>
            <p className="profile-card-eyebrow">Gửi lời mời</p>
            <h2 className="profile-card-title">Nhập ID của bạn bè</h2>
          </div>
          <form
            className="invite-form"
            noValidate
            onSubmit={(event) => void handleSendInvite(event)}
          >
            <input
              autoCapitalize="characters"
              autoComplete="off"
              className="profile-input invite-code-input"
              inputMode="text"
              maxLength={20}
              onChange={(event) => {
                setInviteCodeInput(
                  event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                )
                setActionError(null)
              }}
              placeholder="Nhập ID, ví dụ: NHAN2026"
              value={inviteCodeInput}
            />
            <button
              className="profile-save-button"
              disabled={
                sending ||
                !CONNECTION_ID_PATTERN.test(inviteCodeInput) ||
                loading
              }
              type="submit"
            >
              {sending ? 'Đang gửi…' : 'Gửi lời mời'}
            </button>
          </form>
        </article>

        {loading ? (
          <div aria-live="polite" className="profile-loading" role="status">
            <span className="loading-indicator" />
            <span>Đang tải danh sách kết nối…</span>
          </div>
        ) : (
          <>
            <ConnectionList
              actionLabel="Chấp nhận"
              emptyText="Chưa có lời mời nào đang chờ bạn."
              onAction={(connection) =>
                void handleRequestAction(connection, 'accept')
              }
              onSecondaryAction={(connection) =>
                void handleRequestAction(connection, 'decline')
              }
              rows={incomingRequests}
              secondaryActionLabel="Từ chối"
              title="Lời mời đến"
              busyConnectionId={busyConnectionId}
              getName={getContactName}
            />
            <ConnectionList
              actionLabel="Hủy"
              emptyText="Bạn chưa gửi lời mời nào."
              onAction={(connection) =>
                void handleRequestAction(connection, 'cancel')
              }
              rows={outgoingRequests}
              title="Đang chờ phản hồi"
              busyConnectionId={busyConnectionId}
              getName={getContactName}
            />
            <ConnectionList
              getProfilePath={(connection) => {
                const contactId =
                  connection.requester_id === userId
                    ? connection.addressee_id
                    : connection.requester_id
                return `/people/${contactId}`
              }}
              getChatPath={(connection) => {
                const contactId =
                  connection.requester_id === userId
                    ? connection.addressee_id
                    : connection.requester_id
                return `/chat/${contactId}`
              }}
              emptyText="Khi bạn kết nối với ai đó, họ sẽ xuất hiện ở đây."
              rows={acceptedConnections}
              title={`Đã kết nối (${acceptedConnections.length})`}
              busyConnectionId={busyConnectionId}
              getName={getContactName}
            />
          </>
        )}
      </div>
    </section>
  )
}

type ConnectionListProps = {
  actionLabel?: string
  busyConnectionId: string | null
  emptyText: string
  getName: (connection: ConnectionRow) => string
  getProfilePath?: (connection: ConnectionRow) => string
  getChatPath?: (connection: ConnectionRow) => string
  onAction?: (connection: ConnectionRow) => void
  onSecondaryAction?: (connection: ConnectionRow) => void
  rows: ConnectionRow[]
  secondaryActionLabel?: string
  title: string
}

function ConnectionList({
  actionLabel,
  busyConnectionId,
  emptyText,
  getName,
  getProfilePath,
  getChatPath,
  onAction,
  onSecondaryAction,
  rows,
  secondaryActionLabel,
  title,
}: ConnectionListProps) {
  return (
    <section className="profile-card connection-list-card">
      <div className="connection-list-heading">
        <h2 className="profile-card-title">{title}</h2>
        <span className="connection-count">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="connection-empty">{emptyText}</p>
      ) : (
        <ul className="connection-list">
          {rows.map((connection) => (
            <li className="connection-row" key={connection.id}>
              {getProfilePath ? (
                <Link
                  aria-label={`Xem hồ sơ của ${getName(connection)}`}
                  className="connection-avatar"
                  to={getProfilePath(connection)}
                >
                  {getName(connection).charAt(0).toLocaleUpperCase('vi-VN')}
                </Link>
              ) : (
                <div aria-hidden="true" className="connection-avatar">
                  {getName(connection).charAt(0).toLocaleUpperCase('vi-VN')}
                </div>
              )}
              <div className="connection-info">
                <p className="connection-name">{getName(connection)}</p>
                <p className="connection-date">
                  {new Date(connection.created_at).toLocaleDateString('vi-VN')}
                </p>
              </div>
              {(onAction || onSecondaryAction || getChatPath) && (
                <div className="connection-actions">
                  {getChatPath && (
                    <Link
                      className="connection-chat-link"
                      to={getChatPath(connection)}
                    >
                      Nhắn tin
                    </Link>
                  )}
                  {onSecondaryAction && secondaryActionLabel && (
                    <button
                      className="connection-secondary-button"
                      disabled={busyConnectionId === connection.id}
                      onClick={() => onSecondaryAction(connection)}
                      type="button"
                    >
                      {secondaryActionLabel}
                    </button>
                  )}
                  {onAction && actionLabel && (
                    <button
                      className="connection-action-button"
                      disabled={busyConnectionId === connection.id}
                      onClick={() => onAction(connection)}
                      type="button"
                    >
                      {busyConnectionId === connection.id
                        ? 'Đang xử lý…'
                        : actionLabel}
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default ConnectionsPage
