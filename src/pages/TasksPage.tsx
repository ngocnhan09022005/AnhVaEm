import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import useAuth from '../hooks/useAuth'
import { SUPABASE_CONFIG_ERROR, supabase } from '../lib/supabase'

type MissionCadence = 'once' | 'daily'
type MissionKind = 'daily_chat' | 'share_location' | 'update_bio'
type AvatarItemKind = 'frame' | 'accessory'

type Mission = {
  id: string
  code: string
  title: string
  description: string
  xp_reward: number
  cadence: MissionCadence
  claim_rule: MissionKind | 'admin_grant'
  sort_order: number
}

type UserMission = {
  mission_id: string
  status: 'in_progress' | 'completed'
  last_completed_on: string | null
  completion_count: number
}

type AvatarItem = {
  code: string
  title: string
  description: string
  kind: AvatarItemKind
  level_required: number
  style_key: string
}

type ProfileProgress = {
  bio: string
  level: number
  xp: number
  equipped_frame: string | null
  equipped_accessory: string | null
}

type MissionReadiness = Record<MissionKind, boolean>

type MissionClaimResult = {
  mission_code: string
  xp_reward: number
  total_xp: number
  old_level: number
  new_level: number
  leveled_up: boolean
  last_completed_on: string
}

const XP_PER_LEVEL = 100
const LOCATION_FRESHNESS_MS = 5 * 60 * 1000
const initialReadiness: MissionReadiness = {
  daily_chat: false,
  share_location: false,
  update_bio: false,
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

function getMissionAction(code: string): { label: string; to: string } | null {
  switch (code) {
    case 'daily_chat':
      return { label: 'Mở Chat', to: '/chat' }
    case 'share_location':
      return { label: 'Mở Bản đồ', to: '/map' }
    case 'update_bio':
      return { label: 'Sửa bio', to: '/profile' }
    default:
      return null
  }
}

function getMissionHint(code: string): string {
  switch (code) {
    case 'daily_chat':
      return 'Gửi hoặc nhận ít nhất một tin nhắn hôm nay.'
    case 'share_location':
      return 'Bật chia sẻ vị trí và để ứng dụng ghi nhận vị trí mới.'
    case 'update_bio':
      return 'Thêm vài dòng giới thiệu vào trang Cá nhân.'
    default:
      return 'Hoàn thành điều kiện được ghi trong mô tả nhiệm vụ.'
  }
}

function getMissionError(error: unknown): string {
  const message = error instanceof Error ? error.message.toLowerCase() : ''
  if (message.includes('mission_not_ready')) {
    return 'Nhiệm vụ chưa đủ điều kiện. Hãy hoàn thành hướng dẫn rồi thử lại.'
  }
  if (message.includes('mission_already_completed')) {
    return 'Bạn đã nhận XP cho nhiệm vụ này rồi.'
  }
  if (message.includes('item_locked')) {
    return 'Bạn cần lên cấp thêm để mở khóa vật phẩm này.'
  }
  if (message.includes('function') || message.includes('schema cache')) {
    return 'Chưa tìm thấy chức năng nhiệm vụ. Hãy chạy migration nhiệm vụ trong Supabase.'
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  }
  return 'Không thực hiện được thao tác. Hãy thử lại sau.'
}

function getAccessoryMark(styleKey: string): string {
  switch (styleKey) {
    case 'accessory-star':
      return '✦'
    case 'accessory-leaf':
      return '❧'
    case 'accessory-heart':
      return '♥'
    case 'accessory-moon':
      return '☾'
    case 'accessory-butterfly':
      return '❀'
    default:
      return '✦'
  }
}

function TasksPage() {
  const { user } = useAuth()
  const userId = user?.id
  const [missions, setMissions] = useState<Mission[]>([])
  const [userMissions, setUserMissions] = useState<UserMission[]>([])
  const [avatarItems, setAvatarItems] = useState<AvatarItem[]>([])
  const [profile, setProfile] = useState<ProfileProgress | null>(null)
  const [readiness, setReadiness] = useState(initialReadiness)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [workingCode, setWorkingCode] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [levelUp, setLevelUp] = useState<MissionClaimResult | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!supabase || !userId) {
      setLoadError(SUPABASE_CONFIG_ERROR)
      setLoading(false)
      return
    }

    const client = supabase
    const todayStart = `${getTodayUtc()}T00:00:00.000Z`
    const freshAfter = new Date(
      Date.now() - LOCATION_FRESHNESS_MS,
    ).toISOString()
    let active = true

    async function loadTasks() {
      setLoading(true)
      setLoadError(null)

      try {
        const [
          missionResult,
          userMissionResult,
          itemResult,
          profileResult,
          chatResult,
          shareResult,
          locationResult,
        ] = await Promise.all([
          client
            .from('missions')
            .select(
              'id, code, title, description, xp_reward, cadence, claim_rule, sort_order',
            )
            .eq('is_active', true)
            .order('sort_order', { ascending: true }),
          client
            .from('user_missions')
            .select('mission_id, status, last_completed_on, completion_count')
            .eq('user_id', userId),
          client
            .from('avatar_items')
            .select('code, title, description, kind, level_required, style_key')
            .eq('is_active', true)
            .order('level_required', { ascending: true }),
          client
            .from('profiles')
            .select('bio, level, xp, equipped_frame, equipped_accessory')
            .eq('id', userId)
            .single(),
          client
            .from('messages')
            .select('id')
            .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
            .gte('created_at', todayStart)
            .limit(1),
          client
            .from('location_shares')
            .select('user_id')
            .eq('user_id', userId)
            .eq('is_sharing', true)
            .maybeSingle(),
          client
            .from('locations')
            .select('user_id')
            .eq('user_id', userId)
            .eq('is_sharing', true)
            .gte('updated_at', freshAfter)
            .maybeSingle(),
        ])

        const results = [
          missionResult,
          userMissionResult,
          itemResult,
          profileResult,
          chatResult,
          shareResult,
          locationResult,
        ]
        const failedResult = results.find((result) => result.error)
        if (failedResult?.error) throw failedResult.error
        if (!active) return

        const loadedProfile = profileResult.data as unknown as ProfileProgress
        setMissions((missionResult.data ?? []) as unknown as Mission[])
        setUserMissions(
          (userMissionResult.data ?? []) as unknown as UserMission[],
        )
        setAvatarItems((itemResult.data ?? []) as unknown as AvatarItem[])
        setProfile(loadedProfile)
        setReadiness({
          daily_chat: (chatResult.data ?? []).length > 0,
          share_location: Boolean(shareResult.data && locationResult.data),
          update_bio: loadedProfile.bio.trim().length > 0,
        })
      } catch {
        if (active) {
          setLoadError(
            'Không tải được nhiệm vụ. Hãy chạy migration nhiệm vụ trong Supabase và kiểm tra kết nối mạng.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadTasks()
    return () => {
      active = false
    }
  }, [reloadKey, userId])

  const missionProgress = useMemo(
    () => new Map(userMissions.map((item) => [item.mission_id, item] as const)),
    [userMissions],
  )

  async function claimMission(mission: Mission) {
    if (!supabase || !userId) {
      setNotice(SUPABASE_CONFIG_ERROR)
      return
    }

    setWorkingCode(mission.code)
    setNotice(null)
    try {
      const { data, error } = await supabase.rpc('claim_mission', {
        p_code: mission.code,
      })
      if (error) throw error

      const result = data as unknown as MissionClaimResult
      setUserMissions((current) => {
        const existing = current.find((item) => item.mission_id === mission.id)
        if (existing) {
          return current.map((item) =>
            item.mission_id === mission.id
              ? {
                  ...item,
                  status: 'completed',
                  last_completed_on: result.last_completed_on,
                  completion_count: item.completion_count + 1,
                }
              : item,
          )
        }
        return [
          ...current,
          {
            mission_id: mission.id,
            status: 'completed',
            last_completed_on: result.last_completed_on,
            completion_count: 1,
          },
        ]
      })
      setProfile((current) =>
        current
          ? { ...current, level: result.new_level, xp: result.total_xp }
          : current,
      )

      if (result.leveled_up) {
        setLevelUp(result)
      } else {
        setNotice(`Tuyệt quá! Bạn nhận được ${result.xp_reward} XP.`)
      }
    } catch (error) {
      setNotice(getMissionError(error))
      if (
        error instanceof Error &&
        error.message.includes('mission_already_completed')
      ) {
        setReloadKey((current) => current + 1)
      }
    } finally {
      setWorkingCode(null)
    }
  }

  async function equipItem(item: AvatarItem) {
    if (!supabase || !userId) {
      setNotice(SUPABASE_CONFIG_ERROR)
      return
    }

    setWorkingCode(item.code)
    setNotice(null)
    try {
      const { error } = await supabase.rpc('equip_avatar_item', {
        p_code: item.code,
      })
      if (error) throw error
      setProfile((current) =>
        current
          ? {
              ...current,
              [item.kind === 'frame' ? 'equipped_frame' : 'equipped_accessory']:
                item.code,
            }
          : current,
      )
      setNotice(`Đã trang bị ${item.title}.`)
    } catch (error) {
      setNotice(getMissionError(error))
    } finally {
      setWorkingCode(null)
    }
  }

  const xpWithinLevel = (profile?.xp ?? 0) % XP_PER_LEVEL
  const todayUtc = getTodayUtc()

  return (
    <section className="tasks-page">
      <header className="tasks-heading">
        <p className="page-eyebrow">Cùng nhau mở khóa</p>
        <h1 className="page-title">Nhiệm vụ</h1>
        <p className="page-description">
          Mỗi hoạt động nhỏ mang lại XP, cấp độ mới và những món đồ xinh cho
          avatar.
        </p>
      </header>

      {notice && (
        <p aria-live="polite" className="tasks-notice" role="status">
          {notice}
        </p>
      )}

      {loadError && (
        <div className="tasks-error" role="alert">
          <span>{loadError}</span>
          <button
            className="tasks-retry-button"
            onClick={() => setReloadKey((current) => current + 1)}
            type="button"
          >
            Thử lại
          </button>
        </div>
      )}

      {loading ? (
        <div aria-live="polite" className="tasks-loading" role="status">
          <span className="loading-indicator" />
          <span>Đang tải hành trình của bạn…</span>
        </div>
      ) : (
        !loadError &&
        profile && (
          <>
            <article className="tasks-level-card">
              <div aria-hidden="true" className="tasks-level-sparkle">
                ✦
              </div>
              <div className="tasks-level-copy">
                <p className="tasks-card-eyebrow">Hành trình của bạn</p>
                <div className="tasks-level-line">
                  <h2>Cấp {profile.level}</h2>
                  <span>{profile.xp.toLocaleString('vi-VN')} XP tổng</span>
                </div>
                <div
                  aria-label={`${xpWithinLevel} trên ${XP_PER_LEVEL} XP tới cấp tiếp theo`}
                  className="tasks-xp-track"
                  role="progressbar"
                  aria-valuemax={XP_PER_LEVEL}
                  aria-valuemin={0}
                  aria-valuenow={xpWithinLevel}
                >
                  <span style={{ width: `${xpWithinLevel}%` }} />
                </div>
                <p className="tasks-xp-caption">
                  {xpWithinLevel}/{XP_PER_LEVEL} XP tới cấp {profile.level + 1}
                </p>
              </div>
            </article>

            <section
              aria-labelledby="missions-heading"
              className="tasks-section"
            >
              <div className="tasks-section-heading">
                <div>
                  <p className="tasks-section-eyebrow">Tích lũy từng chút</p>
                  <h2 id="missions-heading">Nhiệm vụ của bạn</h2>
                </div>
                <span className="tasks-count">{missions.length}</span>
              </div>

              {missions.length === 0 ? (
                <p className="tasks-empty">
                  Chưa có nhiệm vụ nào. Hãy thêm nhiệm vụ vào bảng missions
                  trong Supabase.
                </p>
              ) : (
                <div className="mission-list">
                  {missions.map((mission) => {
                    const state = missionProgress.get(mission.id)
                    const readinessKey =
                      mission.claim_rule !== 'admin_grant'
                        ? mission.claim_rule
                        : null
                    const ready = readinessKey ? readiness[readinessKey] : false
                    const isComplete =
                      mission.cadence === 'once'
                        ? state?.status === 'completed'
                        : state?.last_completed_on === todayUtc
                    const isWorking = workingCode === mission.code
                    const action = getMissionAction(mission.claim_rule)
                    const adminAwarded = mission.claim_rule === 'admin_grant'

                    return (
                      <article className="mission-card" key={mission.id}>
                        <div
                          aria-hidden="true"
                          className={`mission-icon mission-icon--${mission.claim_rule}`}
                        >
                          {mission.claim_rule === 'daily_chat'
                            ? '♡'
                            : mission.claim_rule === 'share_location'
                              ? '⌖'
                              : mission.claim_rule === 'update_bio'
                                ? '✧'
                                : '•'}
                        </div>
                        <div className="mission-copy">
                          <div className="mission-title-row">
                            <h3>{mission.title}</h3>
                            <span className="mission-xp">
                              +{mission.xp_reward} XP
                            </span>
                          </div>
                          <p>{mission.description}</p>
                          <small>
                            {adminAwarded
                              ? 'Nhiệm vụ này được quản trị viên xác nhận và trao XP.'
                              : getMissionHint(mission.claim_rule)}
                          </small>
                          <div className="mission-footer">
                            {action && (
                              <Link className="mission-link" to={action.to}>
                                {action.label} <span aria-hidden="true">↗</span>
                              </Link>
                            )}
                            <button
                              className={`mission-claim-button${isComplete ? ' is-complete' : ''}`}
                              disabled={
                                isComplete ||
                                adminAwarded ||
                                !ready ||
                                workingCode !== null
                              }
                              onClick={() => void claimMission(mission)}
                              type="button"
                            >
                              {isWorking
                                ? 'Đang nhận…'
                                : isComplete
                                  ? mission.cadence === 'daily'
                                    ? 'Đã nhận hôm nay'
                                    : 'Đã hoàn thành'
                                  : adminAwarded
                                    ? 'Chờ admin xác nhận'
                                    : ready
                                      ? 'Nhận XP'
                                      : 'Chưa sẵn sàng'}
                            </button>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            <section
              aria-labelledby="avatar-items-heading"
              className="tasks-section"
            >
              <div className="tasks-section-heading">
                <div>
                  <p className="tasks-section-eyebrow">Mở khóa theo cấp độ</p>
                  <h2 id="avatar-items-heading">Khung & phụ kiện</h2>
                </div>
                <span className="tasks-count">{avatarItems.length}</span>
              </div>

              {avatarItems.length === 0 ? (
                <p className="tasks-empty">
                  Chưa có vật phẩm. Hãy chạy migration để thêm bộ sưu tập
                  avatar.
                </p>
              ) : (
                <div className="avatar-item-grid">
                  {avatarItems.map((item) => {
                    const unlocked = item.level_required <= profile.level
                    const equipped =
                      item.kind === 'frame'
                        ? profile.equipped_frame === item.code
                        : profile.equipped_accessory === item.code
                    const label = item.kind === 'frame' ? 'Khung' : 'Phụ kiện'

                    return (
                      <article
                        className={`avatar-item-card${unlocked ? '' : ' is-locked'}`}
                        key={item.code}
                      >
                        <div
                          aria-hidden="true"
                          className={`avatar-item-preview ${item.kind === 'frame' ? 'is-frame' : 'is-accessory'}`}
                          data-style={item.style_key}
                        >
                          {item.kind === 'frame' ? (
                            <span className="avatar-item-preview-avatar">
                              ♡
                            </span>
                          ) : (
                            <span className="avatar-item-preview-mark">
                              {getAccessoryMark(item.style_key)}
                            </span>
                          )}
                        </div>
                        <div className="avatar-item-copy">
                          <span className="avatar-item-kind">{label}</span>
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                        </div>
                        <div className="avatar-item-footer">
                          <span className="avatar-item-level">
                            {unlocked
                              ? 'Đã mở khóa'
                              : `Mở ở cấp ${item.level_required}`}
                          </span>
                          {unlocked && (
                            <button
                              className="avatar-equip-button"
                              disabled={equipped || workingCode !== null}
                              onClick={() => void equipItem(item)}
                              type="button"
                            >
                              {workingCode === item.code
                                ? 'Đang lưu…'
                                : equipped
                                  ? 'Đang dùng'
                                  : 'Trang bị'}
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          </>
        )
      )}

      {levelUp && (
        <div
          className="level-up-backdrop"
          onClick={() => setLevelUp(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setLevelUp(null)
          }}
          role="presentation"
          tabIndex={-1}
        >
          <section
            aria-labelledby="level-up-title"
            aria-modal="true"
            className="level-up-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div aria-hidden="true" className="level-up-art">
              <span>✦</span>
              <span>♡</span>
              <span>✧</span>
            </div>
            <p className="tasks-card-eyebrow">Một cột mốc mới</p>
            <h2 id="level-up-title">Lên cấp {levelUp.new_level}!</h2>
            <p>
              Bạn vừa nhận {levelUp.xp_reward} XP. Một khung hoặc phụ kiện
              avatar mới đang chờ bạn mở khóa.
            </p>
            <button
              autoFocus
              className="level-up-button"
              onClick={() => setLevelUp(null)}
              type="button"
            >
              Tiếp tục hành trình
            </button>
          </section>
        </div>
      )}
    </section>
  )
}

export default TasksPage
