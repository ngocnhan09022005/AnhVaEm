import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import type { AdminMission, AdminUser } from '../../types/admin'

type MissionDraft = Omit<AdminMission, 'id'> & { id: string | null }

const emptyDraft: MissionDraft = {
  cadence: 'once',
  claim_rule: 'admin_grant',
  code: '',
  description: '',
  id: null,
  is_active: true,
  sort_order: 10,
  title: '',
  xp_reward: 25,
}

function AdminMissionsPanel({ onChanged }: { onChanged: () => void }) {
  const [missions, setMissions] = useState<AdminMission[]>([])
  const [users, setUsers] = useState<AdminUser[]>([])
  const [draft, setDraft] = useState<MissionDraft>(emptyDraft)
  const [recipientId, setRecipientId] = useState('')
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    async function loadData() {
      if (!supabase) {
        setError('Chưa cấu hình Supabase trong .env.local.')
        setLoading(false)
        return
      }
      setLoading(true)
      const [missionResult, userResult] = await Promise.all([
        supabase
          .from('missions')
          .select(
            'id, code, title, description, xp_reward, cadence, claim_rule, is_active, sort_order',
          )
          .order('sort_order', { ascending: true }),
        supabase.rpc('admin_list_users', { p_search: null }),
      ])
      if (!active) return
      if (missionResult.error || userResult.error) {
        setError(
          'Không tải được nhiệm vụ hoặc danh sách user. Hãy kiểm tra migration quản trị.',
        )
      } else {
        setMissions((missionResult.data ?? []) as unknown as AdminMission[])
        setUsers((userResult.data ?? []) as unknown as AdminUser[])
        setError(null)
      }
      setLoading(false)
    }
    void loadData()
    return () => {
      active = false
    }
  }, [reloadKey])

  function editMission(mission: AdminMission) {
    setDraft({ ...mission })
    setNotice(null)
    setError(null)
    document
      .getElementById('admin-mission-editor')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function resetDraft() {
    setDraft({ ...emptyDraft })
    setNotice(null)
    setError(null)
  }

  async function saveMission(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setWorking(true)
    setError(null)
    setNotice(null)
    const { error: saveError } = await supabase.rpc('admin_upsert_mission', {
      p_id: draft.id,
      p_code: draft.code.trim().toLowerCase(),
      p_title: draft.title.trim(),
      p_description: draft.description.trim(),
      p_xp_reward: Number(draft.xp_reward),
      p_cadence: draft.cadence,
      p_claim_rule: draft.claim_rule,
      p_is_active: draft.is_active,
      p_sort_order: Number(draft.sort_order),
    })
    if (saveError) {
      setError(
        saveError.message.includes('duplicate key')
          ? 'Mã nhiệm vụ này đã được sử dụng.'
          : 'Không lưu được nhiệm vụ. Kiểm tra mã, XP và mô tả rồi thử lại.',
      )
    } else {
      const successMessage = draft.id
        ? 'Đã cập nhật nhiệm vụ.'
        : 'Đã thêm nhiệm vụ mới.'
      setDraft({ ...emptyDraft })
      setNotice(successMessage)
      setError(null)
      setReloadKey((value) => value + 1)
      onChanged()
    }
    setWorking(false)
  }

  async function awardMission(mission: AdminMission) {
    if (!supabase || !recipientId) {
      setError('Hãy chọn user trước khi cộng điểm nhiệm vụ.')
      return
    }
    setWorking(true)
    setError(null)
    setNotice(null)
    const { error: awardError } = await supabase.rpc('admin_award_mission', {
      p_target_user_id: recipientId,
      p_mission_id: mission.id,
    })
    if (awardError) {
      setError(
        awardError.message.includes('mission_already_completed')
          ? 'User đã nhận nhiệm vụ này theo chu kỳ hiện tại.'
          : 'Không cộng được XP nhiệm vụ. Hãy kiểm tra tài khoản và thử lại.',
      )
    } else {
      const recipient = users.find((user) => user.user_id === recipientId)
      setNotice(
        `Đã trao “${mission.title}” và +${mission.xp_reward} XP cho ${recipient?.display_name || recipient?.email || 'user'}.`,
      )
      onChanged()
    }
    setWorking(false)
  }

  return (
    <section className="admin-section" aria-labelledby="admin-missions-heading">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">Nhiệm vụ và phần thưởng</p>
          <h2 id="admin-missions-heading">Quản lý task</h2>
        </div>
        <span className="admin-count-badge">{missions.length} nhiệm vụ</span>
      </div>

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

      <form
        className="admin-mission-editor"
        id="admin-mission-editor"
        onSubmit={(event) => void saveMission(event)}
      >
        <div className="admin-form-heading">
          <div>
            <h3>{draft.id ? 'Cập nhật nhiệm vụ' : 'Thêm nhiệm vụ'}</h3>
            <p>Nhiệm vụ admin giao sẽ được xác nhận và cộng XP trực tiếp.</p>
          </div>
          {draft.id && (
            <button
              className="admin-button is-secondary"
              onClick={resetDraft}
              type="button"
            >
              Tạo mới
            </button>
          )}
        </div>
        <div className="admin-mission-form-grid">
          <label>
            Mã nhiệm vụ
            <input
              autoCapitalize="none"
              maxLength={100}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  code: event.target.value
                    .replace(/[^a-zA-Z0-9_]/g, '')
                    .toLowerCase(),
                }))
              }
              pattern="[a-z0-9_]{1,100}"
              required
              value={draft.code}
            />
          </label>
          <label>
            Tên nhiệm vụ
            <input
              maxLength={160}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  title: event.target.value,
                }))
              }
              required
              value={draft.title}
            />
          </label>
          <label>
            XP thưởng
            <input
              max={10000}
              min={1}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  xp_reward: Number(event.target.value),
                }))
              }
              required
              type="number"
              value={draft.xp_reward}
            />
          </label>
          <label>
            Chu kỳ
            <select
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  cadence: event.target.value as AdminMission['cadence'],
                }))
              }
              value={draft.cadence}
            >
              <option value="once">Một lần</option>
              <option value="daily">Mỗi ngày</option>
            </select>
          </label>
          <label>
            Điều kiện nhận
            <select
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  claim_rule: event.target.value as AdminMission['claim_rule'],
                }))
              }
              value={draft.claim_rule}
            >
              <option value="admin_grant">Admin xác nhận</option>
              <option value="daily_chat">Có nhắn tin hôm nay</option>
              <option value="share_location">Đang chia sẻ vị trí</option>
              <option value="update_bio">Đã cập nhật bio</option>
            </select>
          </label>
          <label>
            Thứ tự hiển thị
            <input
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  sort_order: Number(event.target.value),
                }))
              }
              type="number"
              value={draft.sort_order}
            />
          </label>
          <label className="admin-checkbox-label">
            <input
              checked={draft.is_active}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  is_active: event.target.checked,
                }))
              }
              type="checkbox"
            />{' '}
            Hiển thị nhiệm vụ
          </label>
          <label className="admin-mission-description">
            Mô tả
            <textarea
              maxLength={1000}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
              rows={3}
              value={draft.description}
            />
          </label>
        </div>
        <button
          className="admin-button is-primary"
          disabled={working}
          type="submit"
        >
          {working ? 'Đang lưu…' : draft.id ? 'Lưu thay đổi' : 'Thêm nhiệm vụ'}
        </button>
      </form>

      <div className="admin-section-subheading">
        <h3>Danh sách nhiệm vụ</h3>
        <label>
          User nhận điểm
          <select
            onChange={(event) => setRecipientId(event.target.value)}
            value={recipientId}
          >
            <option value="">Chọn user</option>
            {users
              .filter((user) => !user.is_blocked)
              .map((user) => (
                <option key={user.user_id} value={user.user_id}>
                  {user.display_name || user.email || user.user_id}
                </option>
              ))}
          </select>
        </label>
      </div>
      {loading ? (
        <div className="admin-loading" role="status">
          <span className="loading-indicator" /> Đang tải nhiệm vụ…
        </div>
      ) : missions.length === 0 ? (
        <div className="admin-empty">Chưa có nhiệm vụ nào.</div>
      ) : (
        <div className="admin-mission-list">
          {missions.map((mission) => (
            <article
              className={`admin-mission-card${mission.is_active ? '' : ' is-inactive'}`}
              key={mission.id}
            >
              <div className="admin-mission-card-copy">
                <span className="admin-mission-code">
                  {mission.code} ·{' '}
                  {mission.cadence === 'daily' ? 'Hàng ngày' : 'Một lần'}
                </span>
                <h4>
                  {mission.title} <span>+{mission.xp_reward} XP</span>
                </h4>
                <p>{mission.description || 'Chưa có mô tả.'}</p>
                <small>
                  {mission.is_active ? 'Đang hiển thị' : 'Đang ẩn'} ·{' '}
                  {mission.claim_rule === 'admin_grant'
                    ? 'Admin xác nhận'
                    : 'Tự nhận theo điều kiện'}
                </small>
              </div>
              <div className="admin-mission-card-actions">
                <button
                  className="admin-button is-secondary"
                  onClick={() => editMission(mission)}
                  type="button"
                >
                  Sửa
                </button>
                {mission.is_active && (
                  <button
                    className="admin-button is-primary"
                    disabled={working || !recipientId}
                    onClick={() => void awardMission(mission)}
                    type="button"
                  >
                    Trao task + XP
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

export default AdminMissionsPanel
