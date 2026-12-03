import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { Link, useNavigate } from 'react-router'
import useAuth from '../hooks/useAuth'
import { getAuthErrorMessage } from '../lib/auth-errors'
import {
  AvatarImageError,
  compressAvatarImage,
  MAX_AVATAR_SIZE,
} from '../lib/compress-avatar'
import { SUPABASE_CONFIG_ERROR, supabase } from '../lib/supabase'

type ProfileRecord = {
  avatar_path: string | null
  bio: string
  display_name: string
  equipped_accessory: string | null
  equipped_frame: string | null
  level: number
  xp: number
}

const MAX_BIO_LENGTH = 280
const SIGNED_URL_LIFETIME_SECONDS = 60 * 60

function getProfileErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof AvatarImageError) return error.message

  const message = error instanceof Error ? error.message.toLowerCase() : ''
  if (message.includes('payload') || message.includes('size')) {
    return 'Ảnh vượt giới hạn 2 MB. Hãy chọn ảnh khác.'
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'Không thể kết nối máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  }

  return fallback
}

function getProfileLoadErrorMessage(error: unknown): string {
  const details =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : {}
  const code = typeof details.code === 'string' ? details.code : ''
  const message =
    typeof details.message === 'string'
      ? details.message.toLowerCase()
      : error instanceof Error
        ? error.message.toLowerCase()
        : ''

  if (code === '42703' || code === 'PGRST204' || code === 'PGRST200') {
    return 'Cơ sở dữ liệu đang thiếu cột hồ sơ. Hãy chạy migration 20261202000200 và 20261202000700 trong Supabase SQL Editor.'
  }
  if (code === 'PGRST116') {
    return 'Tài khoản chưa có hồ sơ trong cơ sở dữ liệu. Migration đăng ký không tự bổ sung tài khoản cũ; hãy chạy 20261202000900_backfill_existing_profiles.sql trong Supabase SQL Editor.'
  }
  if (code === 'PGRST205') {
    return "Supabase chưa tìm thấy bảng public.profiles. Kiểm tra VITE_SUPABASE_URL đang trỏ đúng project; nếu bảng đã có, chạy NOTIFY pgrst, 'reload schema' trong SQL Editor. Nếu bảng chưa có, chạy migration 20261202000000 trước."
  }
  if (code === '42P01') {
    return 'Chưa có bảng hồ sơ trong Supabase. Hãy chạy các migration theo thứ tự bắt đầu từ 20261202000000.'
  }
  if (code === '42501') {
    return 'Supabase đang chặn quyền đọc hồ sơ. Hãy chạy lại migration 20261202000000 để cài policy RLS.'
  }
  if (
    message.includes('network') ||
    message.includes('fetch') ||
    message.includes('timeout')
  ) {
    return 'Không thể kết nối Supabase. Hãy kiểm tra mạng và cấu hình .env.local rồi thử lại.'
  }

  return `Không tải được hồ sơ${code ? ` (mã lỗi ${code})` : ''}. Hãy thử lại; nếu lỗi còn, gửi mình mã lỗi để xác định migration đang thiếu.`
}

function ProfilePage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const userId = user?.id
  const previewUrlRef = useRef<string | null>(null)
  const [profile, setProfile] = useState<ProfileRecord | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [bio, setBio] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [avatarStatus, setAvatarStatus] = useState<string | null>(null)
  const [pageError, setPageError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const [isAdmin, setIsAdmin] = useState(false)

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    }
  }, [])

  useEffect(() => {
    let active = true
    async function checkAdminAccess() {
      if (!supabase || !userId) {
        setIsAdmin(false)
        return
      }
      const { data, error } = await supabase.rpc('admin_is_admin')
      if (active && !error) setIsAdmin(data === true)
    }
    void checkAdminAccess()
    return () => {
      active = false
    }
  }, [userId])

  useEffect(() => {
    let active = true

    async function loadProfile() {
      if (!supabase || !userId) {
        setPageError(SUPABASE_CONFIG_ERROR)
        setLoading(false)
        return
      }

      setLoading(true)
      setPageError(null)
      setAvatarError(null)

      try {
        const { data, error } = await supabase
          .from('profiles')
          .select(
            'display_name, bio, avatar_path, level, xp, equipped_frame, equipped_accessory',
          )
          .eq('id', userId)
          .single()

        if (error) throw error

        const loadedProfile = data as unknown as ProfileRecord
        if (!active) return

        setProfile(loadedProfile)
        setDisplayName(loadedProfile.display_name)
        setBio(loadedProfile.bio)

        if (loadedProfile.avatar_path) {
          const { data: signedData, error: signedError } =
            await supabase.storage
              .from('avatars')
              .createSignedUrl(
                loadedProfile.avatar_path,
                SIGNED_URL_LIFETIME_SECONDS,
              )

          if (!active) return
          if (signedError) {
            setAvatarError('Không tải được ảnh đại diện đã lưu.')
          } else {
            setAvatarUrl(signedData.signedUrl)
          }
        } else {
          setAvatarUrl(null)
        }
      } catch (error) {
        if (active) {
          setPageError(getProfileLoadErrorMessage(error))
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadProfile()
    return () => {
      active = false
    }
  }, [reloadToken, userId])

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    setSuccessMessage(null)

    const cleanName = displayName.trim()
    const cleanBio = bio.trim()
    if (!cleanName) {
      setFormError('Vui lòng nhập tên hiển thị.')
      return
    }
    if (cleanName.length > 80) {
      setFormError('Tên hiển thị không được dài quá 80 ký tự.')
      return
    }
    if (cleanBio.length > MAX_BIO_LENGTH) {
      setFormError(`Bio không được dài quá ${MAX_BIO_LENGTH} ký tự.`)
      return
    }
    if (!supabase || !userId) {
      setFormError(SUPABASE_CONFIG_ERROR)
      return
    }

    setSaving(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ display_name: cleanName, bio: cleanBio })
        .eq('id', userId)
        .select('id')
        .single()

      if (error) throw error

      setProfile((current) =>
        current
          ? { ...current, display_name: cleanName, bio: cleanBio }
          : current,
      )
      setDisplayName(cleanName)
      setBio(cleanBio)
      setSuccessMessage('Đã lưu thông tin cá nhân.')
    } catch (error) {
      setFormError(
        getProfileErrorMessage(
          error,
          'Không lưu được hồ sơ. Vui lòng thử lại.',
        ),
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleSignOut() {
    setSignOutError(null)
    setSigningOut(true)

    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      setSignOutError(getAuthErrorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    setAvatarError(null)
    setSuccessMessage(null)

    if (!supabase || !userId) {
      setAvatarError(SUPABASE_CONFIG_ERROR)
      return
    }

    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    const localPreview = URL.createObjectURL(file)
    previewUrlRef.current = localPreview
    setPreviewUrl(localPreview)
    setAvatarStatus('Đang nén ảnh…')

    try {
      const compressedFile = await compressAvatarImage(file)
      if (compressedFile.size > MAX_AVATAR_SIZE) {
        throw new AvatarImageError('Ảnh sau khi nén vẫn vượt quá 2 MB.')
      }

      setAvatarStatus('Đang tải ảnh lên…')
      const extension = compressedFile.type === 'image/webp' ? 'webp' : 'jpg'
      const objectPath = `${userId}/${crypto.randomUUID()}.${extension}`
      const storage = supabase.storage.from('avatars')
      const { error: uploadError } = await storage.upload(
        objectPath,
        compressedFile,
        {
          cacheControl: '3600',
          contentType: compressedFile.type,
          upsert: false,
        },
      )

      if (uploadError) throw uploadError

      let signedUrl: string
      try {
        const { data: signedData, error: signedError } =
          await storage.createSignedUrl(objectPath, SIGNED_URL_LIFETIME_SECONDS)
        if (signedError) throw signedError
        signedUrl = signedData.signedUrl

        const { error: profileError } = await supabase
          .from('profiles')
          .update({ avatar_path: objectPath })
          .eq('id', userId)
          .select('id')
          .single()
        if (profileError) throw profileError
      } catch (error) {
        await storage.remove([objectPath])
        throw error
      }

      const previousPath = profile?.avatar_path
      setProfile((current) =>
        current ? { ...current, avatar_path: objectPath } : current,
      )
      setAvatarUrl(signedUrl)
      setPreviewUrl(null)
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
      setSuccessMessage('Đã cập nhật ảnh đại diện.')

      if (previousPath && previousPath !== objectPath) {
        try {
          const { error: cleanupError } = await storage.remove([previousPath])
          if (cleanupError) {
            setAvatarError('Ảnh mới đã lưu, nhưng chưa xóa được ảnh cũ.')
          }
        } catch {
          setAvatarError('Ảnh mới đã lưu, nhưng chưa xóa được ảnh cũ.')
        }
      }
    } catch (error) {
      setPreviewUrl(null)
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
      setAvatarError(
        getProfileErrorMessage(
          error,
          'Không tải được ảnh lên. Hãy thử lại sau.',
        ),
      )
    } finally {
      setAvatarStatus(null)
    }
  }

  const visibleAvatarUrl = previewUrl ?? avatarUrl
  const initials =
    displayName.trim().charAt(0).toLocaleUpperCase('vi-VN') || '♡'

  return (
    <section className="profile-page">
      <header className="profile-heading">
        <p className="page-eyebrow">Không gian riêng</p>
        <h1 className="page-title">Cá nhân</h1>
        <p className="page-description">
          Chỉnh sửa hồ sơ nhỏ của bạn và xem hành trình đã tích lũy.
        </p>
      </header>

      {pageError && (
        <div className="profile-message profile-message-error" role="alert">
          <span>{pageError}</span>
          {!loading && (
            <button
              className="profile-retry-button"
              onClick={() => setReloadToken((current) => current + 1)}
              type="button"
            >
              Thử lại
            </button>
          )}
        </div>
      )}

      {successMessage && (
        <p className="profile-message profile-message-success" role="status">
          {successMessage}
        </p>
      )}

      {loading ? (
        <div aria-live="polite" className="profile-loading" role="status">
          <span className="loading-indicator" />
          <span>Đang tải hồ sơ…</span>
        </div>
      ) : (
        profile && (
          <div className="profile-grid">
            <article className="profile-card profile-identity-card">
              <div
                className="profile-avatar-frame"
                data-frame={profile.equipped_frame ?? undefined}
              >
                <div className="profile-avatar-content">
                  {visibleAvatarUrl ? (
                    <img
                      alt="Ảnh đại diện"
                      className="profile-avatar-image"
                      onError={() => setAvatarUrl(null)}
                      src={visibleAvatarUrl}
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="profile-avatar-fallback"
                    >
                      {initials}
                    </span>
                  )}
                </div>
                {profile.equipped_accessory && (
                  <span
                    aria-hidden="true"
                    className="profile-avatar-accessory"
                    data-accessory={profile.equipped_accessory}
                  >
                    {profile.equipped_accessory === 'accessory_star'
                      ? '✦'
                      : profile.equipped_accessory === 'accessory_leaf'
                        ? '❧'
                        : profile.equipped_accessory === 'accessory_heart'
                          ? '♥'
                          : profile.equipped_accessory === 'accessory_moon'
                            ? '☾'
                            : '❀'}
                  </span>
                )}
              </div>
              <div className="profile-identity-copy">
                <p className="profile-card-eyebrow">Ảnh đại diện</p>
                <p className="profile-email">{user?.email}</p>
                <label className="profile-upload-button">
                  <span>{avatarStatus ? 'Đang xử lý…' : 'Tải ảnh lên'}</span>
                  <input
                    accept="image/*"
                    className="profile-file-input"
                    disabled={avatarStatus !== null}
                    onChange={(event) => void handleAvatarChange(event)}
                    type="file"
                  />
                </label>
                <p className="profile-image-hint">
                  Ảnh gốc tối đa 12 MB, sẽ được nén còn dưới 2 MB.
                </p>
              </div>
            </article>

            <article className="profile-card profile-edit-card">
              <div>
                <p className="profile-card-eyebrow">Hồ sơ của bạn</p>
                <h2 className="profile-card-title">Thông tin cá nhân</h2>
              </div>
              <form
                className="profile-form"
                noValidate
                onSubmit={(event) => void handleSaveProfile(event)}
              >
                <label className="profile-field">
                  <span>Tên hiển thị</span>
                  <input
                    autoComplete="nickname"
                    className="profile-input"
                    maxLength={80}
                    onChange={(event) => {
                      setDisplayName(event.target.value)
                      setFormError(null)
                    }}
                    placeholder="Tên mọi người sẽ nhìn thấy"
                    value={displayName}
                  />
                </label>

                <label className="profile-field">
                  <span>Bio</span>
                  <textarea
                    className="profile-input profile-textarea"
                    maxLength={MAX_BIO_LENGTH}
                    onChange={(event) => {
                      setBio(event.target.value)
                      setFormError(null)
                    }}
                    placeholder="Một chút về bạn…"
                    rows={4}
                    value={bio}
                  />
                  <span className="profile-character-count">
                    {bio.length}/{MAX_BIO_LENGTH}
                  </span>
                </label>

                {formError && (
                  <p
                    className="profile-message profile-message-error"
                    role="alert"
                  >
                    {formError}
                  </p>
                )}

                <button
                  className="profile-save-button"
                  disabled={saving}
                  type="submit"
                >
                  {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
                </button>
              </form>
            </article>

            <article
              aria-label="Cấp độ và kinh nghiệm"
              className="profile-card profile-level-card"
            >
              <div className="profile-level-mark" aria-hidden="true">
                ✦
              </div>
              <div className="profile-level-copy">
                <p className="profile-card-eyebrow">Hành trình của bạn</p>
                <h2 className="profile-level-title">Cấp {profile.level}</h2>
                <p className="profile-xp-value">
                  {profile.xp.toLocaleString('vi-VN')} XP tích lũy
                </p>
              </div>
            </article>

            {avatarStatus && (
              <p
                aria-live="polite"
                className="profile-inline-status"
                role="status"
              >
                {avatarStatus}
              </p>
            )}
            {avatarError && (
              <p className="profile-message profile-message-error" role="alert">
                {avatarError}
              </p>
            )}
          </div>
        )
      )}

      {profile && (
        <Link className="profile-connections-link" to="/profile/connections">
          <span className="profile-connections-icon" aria-hidden="true">
            ♡
          </span>
          <span>
            <strong>ID kết nối và bạn bè</strong>
            <small>Quản lý lời mời và danh sách bạn bè</small>
          </span>
          <span aria-hidden="true" className="profile-connections-arrow">
            →
          </span>
        </Link>
      )}

      {isAdmin && (
        <Link className="profile-connections-link" to="/admin">
          <span className="profile-connections-icon" aria-hidden="true">
            ◈
          </span>
          <span>
            <strong>Trung tâm quản trị</strong>
            <small>Quản lý user, bài viết và nhiệm vụ</small>
          </span>
          <span aria-hidden="true" className="profile-connections-arrow">
            →
          </span>
        </Link>
      )}

      <div className="profile-signout-section">
        <p className="profile-signout-label">Phiên đăng nhập</p>
        {signOutError && (
          <p
            className="profile-message profile-message-error profile-signout-error"
            role="alert"
          >
            {signOutError}
          </p>
        )}
        <button
          className="signout-button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          type="button"
        >
          {signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
        </button>
      </div>
    </section>
  )
}

export default ProfilePage
