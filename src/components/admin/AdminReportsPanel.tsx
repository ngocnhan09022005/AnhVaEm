import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { AdminReport } from '../../types/admin'

type AdminReportsPanelProps = {
  onChanged: () => void
}

const reasonLabels: Record<AdminReport['reason'], string> = {
  harassment: 'Quấy rối hoặc bắt nạt',
  inappropriate: 'Nội dung không phù hợp',
  misinformation: 'Thông tin sai lệch',
  other: 'Lý do khác',
  spam: 'Spam hoặc quảng cáo',
}

function AdminReportsPanel({ onChanged }: AdminReportsPanelProps) {
  const [reports, setReports] = useState<AdminReport[]>([])
  const [loading, setLoading] = useState(true)
  const [workingId, setWorkingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    async function loadReports() {
      if (!supabase) {
        setError('Chưa cấu hình Supabase trong .env.local.')
        setLoading(false)
        return
      }
      setLoading(true)
      const { data, error: queryError } =
        await supabase.rpc('admin_list_reports')
      if (!active) return
      if (queryError) {
        setError(
          queryError.message.includes('admin_required')
            ? 'Tài khoản hiện tại chưa được cấp quyền admin.'
            : 'Không tải được danh sách báo cáo. Hãy kiểm tra migration quản trị.',
        )
      } else {
        setReports((data ?? []) as unknown as AdminReport[])
        setError(null)
      }
      setLoading(false)
    }
    void loadReports()
    return () => {
      active = false
    }
  }, [reloadKey])

  async function moderate(
    report: AdminReport,
    action: 'hide' | 'dismiss' | 'restore',
  ) {
    if (!supabase) return
    if (
      action === 'hide' &&
      !window.confirm('Ẩn bài viết này khỏi bảng tin của mọi người?')
    )
      return
    setWorkingId(report.report_id)
    setError(null)
    setNotice(null)
    const { error: actionError } = await supabase.rpc(
      'admin_moderate_post_report',
      {
        p_report_id: report.report_id,
        p_action: action,
        p_note: action === 'hide' ? 'Ẩn sau khi quản trị viên xem xét.' : '',
      },
    )
    if (actionError) {
      setError(
        actionError.message.includes('report_already_reviewed')
          ? 'Báo cáo này đã được quản trị viên khác xử lý.'
          : actionError.message.includes('post_has_other_active_moderation')
            ? 'Bài viết vẫn đang bị ẩn theo một báo cáo khác.'
            : 'Không cập nhật được trạng thái báo cáo. Hãy thử lại.',
      )
    } else {
      setNotice(
        action === 'hide'
          ? 'Đã ẩn bài viết và đóng báo cáo.'
          : action === 'restore'
            ? 'Đã khôi phục bài viết.'
            : 'Đã đánh dấu báo cáo là không vi phạm.',
      )
      setReloadKey((value) => value + 1)
      onChanged()
    }
    setWorkingId(null)
  }

  return (
    <section className="admin-section" aria-labelledby="admin-reports-heading">
      <div className="admin-section-heading">
        <div>
          <p className="admin-eyebrow">Kiểm duyệt nội dung</p>
          <h2 id="admin-reports-heading">Bài viết bị báo cáo</h2>
        </div>
        <span className="admin-count-badge">
          {reports.filter((report) => report.status === 'pending').length} đang
          chờ
        </span>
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
      {loading ? (
        <div className="admin-loading" role="status">
          <span className="loading-indicator" /> Đang tải báo cáo…
        </div>
      ) : reports.length === 0 ? (
        <div className="admin-empty">Chưa có bài viết nào bị báo cáo.</div>
      ) : (
        <div className="admin-report-list">
          {reports.map((report) => {
            const busy = workingId === report.report_id
            const canRestore =
              report.status === 'resolved' &&
              report.resolution_action === 'hide' &&
              Boolean(report.post_id)
            return (
              <article className="admin-report-card" key={report.report_id}>
                <header className="admin-report-header">
                  <div>
                    <span
                      className={`admin-status ${report.status === 'pending' ? 'is-warning' : report.status === 'resolved' ? 'is-active' : 'is-muted'}`}
                    >
                      {report.status === 'pending'
                        ? 'Chờ xem xét'
                        : report.status === 'resolved'
                          ? 'Đã xử lý'
                          : 'Đã bỏ qua'}
                    </span>
                    <h3>{reasonLabels[report.reason]}</h3>
                  </div>
                  <time dateTime={report.created_at}>
                    {new Intl.DateTimeFormat('vi-VN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(report.created_at))}
                  </time>
                </header>
                <div className="admin-report-meta">
                  <span>
                    <strong>Báo cáo bởi</strong>{' '}
                    {report.reporter_name ||
                      report.reporter_email ||
                      'Tài khoản đã xóa'}
                  </span>
                  <span>
                    <strong>Tác giả</strong>{' '}
                    {report.post_author_name || 'Thành viên'}
                  </span>
                </div>
                <blockquote className="admin-report-post">
                  {report.post_body ||
                    'Bài viết đã bị xóa; nội dung lưu trữ không còn.'}
                </blockquote>
                {report.details && (
                  <p className="admin-report-details">
                    <strong>Ghi chú:</strong> {report.details}
                  </p>
                )}
                {report.resolution_note && report.status !== 'pending' && (
                  <p className="admin-report-details">
                    <strong>Ghi nhận xử lý:</strong> {report.resolution_note}
                  </p>
                )}
                {report.status === 'pending' && (
                  <div className="admin-report-actions">
                    <button
                      className="admin-button is-danger"
                      disabled={busy}
                      onClick={() => void moderate(report, 'hide')}
                      type="button"
                    >
                      Ẩn bài viết
                    </button>
                    <button
                      className="admin-button is-secondary"
                      disabled={busy}
                      onClick={() => void moderate(report, 'dismiss')}
                      type="button"
                    >
                      Không vi phạm
                    </button>
                  </div>
                )}
                {canRestore && (
                  <div className="admin-report-actions">
                    <button
                      className="admin-button is-secondary"
                      disabled={busy}
                      onClick={() => void moderate(report, 'restore')}
                      type="button"
                    >
                      Khôi phục bài viết
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default AdminReportsPanel
