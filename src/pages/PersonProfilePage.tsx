import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import useAuth from '../hooks/useAuth'
import { SUPABASE_CONFIG_ERROR, supabase } from '../lib/supabase'
import '../person-profile.css'

type PersonProfileRecord = {
  avatar_path: string | null
  avatar_url: string | null
  bio: string
  display_name: string
  equipped_accessory: string | null
  equipped_frame: string | null
  level: number
  xp: number
}

const SIGNED_URL_LIFETIME_SECONDS = 60 * 60

function PersonProfilePage() {
  const { personId = '' } = useParams()
  const { user } = useAuth()
  const [profile, setProfile] = useState<PersonProfileRecord | null>(null)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadProfile() {
      if (!supabase || !personId) {
        setError(SUPABASE_CONFIG_ERROR)
        setLoading(false)
        return
      }

      setLoading(true)
      setError(null)
      try {
        const { data, error: profileError } = await supabase
          .from('profiles')
          .select(
            'display_name, bio, avatar_url, avatar_path, level, xp, equipped_frame, equipped_accessory',
          )
          .eq('id', personId)
          .maybeSingle()

        if (profileError) throw profileError
        if (!data) {
          throw new Error(
            'Bạn chỉ xem được hồ sơ của mình và bạn bè đã kết nối.',
          )
        }

        const loadedProfile = data as unknown as PersonProfileRecord
        let loadedAvatarUrl = loadedProfile.avatar_url
        if (loadedProfile.avatar_path) {
          const { data: signedData, error: signedError } =
            await supabase.storage
              .from('avatars')
              .createSignedUrl(
                loadedProfile.avatar_path,
                SIGNED_URL_LIFETIME_SECONDS,
              )
          if (signedError) throw signedError
          loadedAvatarUrl = signedData.signedUrl
        }

        if (!active) return
        setProfile(loadedProfile)
        setAvatarUrl(loadedAvatarUrl)
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Không tải được hồ sơ này. Hãy thử lại.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadProfile()
    return () => {
      active = false
    }
  }, [personId])

  if (personId && personId === user?.id) {
    return <Navigate replace to="/profile" />
  }

  const initials =
    profile?.display_name.trim().charAt(0).toLocaleUpperCase('vi-VN') || '♡'

  return (
    <section className="person-profile-page">
      <Link className="person-profile-back" to="/home">
        ← Về trang chủ
      </Link>

      {loading ? (
        <div aria-live="polite" className="profile-loading" role="status">
          <span className="loading-indicator" />
          <span>Đang tải hồ sơ…</span>
        </div>
      ) : error ? (
        <div className="profile-message profile-message-error" role="alert">
          {error}
        </div>
      ) : (
        profile && (
          <>
            <article className="profile-card person-profile-hero">
              <div
                className="profile-avatar-frame person-profile-avatar-frame"
                data-frame={profile.equipped_frame ?? undefined}
              >
                <div className="profile-avatar-content">
                  {avatarUrl ? (
                    <img
                      alt={`Ảnh đại diện của ${profile.display_name || 'bạn bè'}`}
                      className="profile-avatar-image"
                      src={avatarUrl}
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

              <div className="person-profile-identity">
                <p className="profile-card-eyebrow">Hồ sơ bạn bè</p>
                <h1>{profile.display_name || 'Thành viên'}</h1>
                <p className="person-profile-level">
                  Cấp {profile.level} <span>·</span>{' '}
                  {profile.xp.toLocaleString('vi-VN')} XP
                </p>
                <Link
                  className="person-profile-chat-link"
                  to={`/chat/${personId}`}
                >
                  Nhắn tin
                </Link>
              </div>
            </article>

            <article className="profile-card person-profile-bio-card">
              <p className="profile-card-eyebrow">Đôi chút về bạn ấy</p>
              <p className="person-profile-bio">
                {profile.bio.trim() || 'Bạn ấy chưa thêm lời giới thiệu.'}
              </p>
            </article>
          </>
        )
      )}
    </section>
  )
}

export default PersonProfilePage
