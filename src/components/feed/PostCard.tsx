import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import FeedMusicPlayer from './FeedMusicPlayer'
import FeedAvatar from './FeedAvatar'
import type { FeedPerson, FeedPost, PostReportReason } from '../../types/feed'
import { formatChatTime } from '../../lib/chat'

type PostCardProps = {
  currentUserId: string
  people: Map<string, FeedPerson>
  post: FeedPost
  onAddComment: (postId: string, body: string) => Promise<void>
  onReport: (
    postId: string,
    reason: PostReportReason,
    details: string,
  ) => Promise<void>
  onShare: (post: FeedPost) => void
  onToggleLike: (post: FeedPost) => void
}

function PostCard({
  currentUserId,
  people,
  post,
  onAddComment,
  onReport,
  onShare,
  onToggleLike,
}: PostCardProps) {
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  const [submittingComment, setSubmittingComment] = useState(false)
  const [commentError, setCommentError] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] =
    useState<PostReportReason>('inappropriate')
  const [reportDetails, setReportDetails] = useState('')
  const [reportError, setReportError] = useState<string | null>(null)
  const [submittingReport, setSubmittingReport] = useState(false)

  async function handleComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = commentDraft.trim()
    if (!body || submittingComment) return

    setSubmittingComment(true)
    setCommentError(null)
    try {
      await onAddComment(post.id, body)
      setCommentDraft('')
      setCommentsOpen(true)
    } catch {
      setCommentError('Chưa gửi được bình luận. Hãy thử lại.')
    } finally {
      setSubmittingComment(false)
    }
  }

  async function handleReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingReport) return
    setSubmittingReport(true)
    setReportError(null)
    try {
      await onReport(post.id, reportReason, reportDetails.trim())
      setReportOpen(false)
      setReportDetails('')
    } catch {
      setReportError('Chưa gửi được báo cáo. Hãy thử lại sau.')
    } finally {
      setSubmittingReport(false)
    }
  }

  return (
    <article className="feed-post-card" id={`post-${post.id}`}>
      <header className="feed-post-header">
        <Link
          aria-label={`Xem hồ sơ của ${post.author.displayName || 'bạn bè'}`}
          className="feed-profile-avatar-link"
          to={
            post.authorId === currentUserId
              ? '/profile'
              : `/people/${post.authorId}`
          }
        >
          <FeedAvatar person={post.author} />
        </Link>
        <span className="feed-post-author-copy">
          <strong>{post.author.displayName || 'Thành viên'}</strong>
          <time dateTime={post.createdAt}>
            {formatChatTime(post.createdAt)}
          </time>
        </span>
        <span aria-label="Bài viết của bạn bè" className="feed-post-privacy">
          ♡
        </span>
      </header>

      {post.body.trim() && <p className="feed-post-body">{post.body}</p>}

      {post.music && (
        <div className="feed-post-music">
          <FeedMusicPlayer music={post.music} />
        </div>
      )}

      {post.media && (
        <div
          aria-label={
            post.media.type === 'image'
              ? 'Ảnh đính kèm bài viết'
              : post.media.type === 'video'
                ? 'Video đính kèm bài viết'
                : 'Âm thanh đính kèm bài viết'
          }
          className={`feed-post-media feed-post-media-${post.media.type}`}
          role="group"
        >
          {post.media.type === 'image' ? (
            <img
              alt={`Ảnh trong bài viết của ${post.author.displayName || 'bạn bè'}`}
              loading="lazy"
              src={post.media.url}
            />
          ) : post.media.type === 'video' ? (
            <video controls playsInline preload="metadata">
              <source src={post.media.url} />
              Trình duyệt chưa hỗ trợ phát video.
            </video>
          ) : (
            <audio controls preload="metadata">
              <source src={post.media.url} />
              Trình duyệt chưa hỗ trợ phát âm thanh.
            </audio>
          )}
        </div>
      )}

      <div className="feed-post-stats">
        <span>
          {post.likeCount > 0
            ? `♥ ${post.likeCount} lượt thích`
            : 'Hãy là người đầu tiên thả tim'}
        </span>
        <button onClick={() => setCommentsOpen((open) => !open)} type="button">
          {post.comments.length} bình luận
        </button>
      </div>

      <div className="feed-post-actions">
        <button
          aria-label={post.isLiked ? 'Bỏ thả tim' : 'Thả tim'}
          aria-pressed={post.isLiked}
          className={`feed-post-action${post.isLiked ? ' is-liked' : ''}`}
          onClick={() => onToggleLike(post)}
          type="button"
        >
          <span aria-hidden="true">{post.isLiked ? '♥' : '♡'}</span>
          <span>Thả tim</span>
        </button>
        <button
          aria-expanded={commentsOpen}
          className="feed-post-action"
          onClick={() => setCommentsOpen((open) => !open)}
          type="button"
        >
          <span aria-hidden="true">◌</span>
          <span>Bình luận</span>
        </button>
        <button
          className="feed-post-action"
          onClick={() => onShare(post)}
          type="button"
        >
          <span aria-hidden="true">↗</span>
          <span>Chia sẻ</span>
        </button>
        {post.authorId !== currentUserId && (
          <button
            aria-label="Báo cáo bài viết"
            className="feed-post-action feed-report-action"
            onClick={() => setReportOpen(true)}
            type="button"
          >
            <span aria-hidden="true">⚑</span>
            <span>Báo cáo</span>
          </button>
        )}
      </div>

      {reportOpen && (
        <div
          className="feed-report-backdrop"
          onClick={() => setReportOpen(false)}
          role="presentation"
        >
          <form
            aria-labelledby={`report-title-${post.id}`}
            aria-modal="true"
            className="feed-report-dialog"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => void handleReport(event)}
            role="dialog"
          >
            <button
              aria-label="Đóng"
              className="feed-report-close"
              onClick={() => setReportOpen(false)}
              type="button"
            >
              ×
            </button>
            <p className="page-eyebrow">Giữ bảng tin an toàn</p>
            <h2 id={`report-title-${post.id}`}>Báo cáo bài viết</h2>
            <label>
              Lý do
              <select
                onChange={(event) =>
                  setReportReason(event.target.value as PostReportReason)
                }
                value={reportReason}
              >
                <option value="inappropriate">Nội dung không phù hợp</option>
                <option value="harassment">Quấy rối hoặc bắt nạt</option>
                <option value="spam">Spam hoặc quảng cáo</option>
                <option value="misinformation">Thông tin sai lệch</option>
                <option value="other">Lý do khác</option>
              </select>
            </label>
            <label>
              Thông tin thêm (không bắt buộc)
              <textarea
                maxLength={1000}
                onChange={(event) => setReportDetails(event.target.value)}
                placeholder="Mô tả ngắn vấn đề"
                rows={3}
                value={reportDetails}
              />
            </label>
            {reportError && (
              <p className="feed-form-error" role="alert">
                {reportError}
              </p>
            )}
            <div className="feed-report-actions">
              <button
                className="feed-report-cancel"
                onClick={() => setReportOpen(false)}
                type="button"
              >
                Để sau
              </button>
              <button
                className="feed-report-submit"
                disabled={submittingReport}
                type="submit"
              >
                {submittingReport ? 'Đang gửi…' : 'Gửi báo cáo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {commentsOpen && (
        <div className="feed-comments">
          {post.comments.length > 0 ? (
            <ul className="feed-comment-list">
              {post.comments.map((comment) => {
                const author = people.get(comment.authorId)
                const name =
                  comment.authorId === currentUserId
                    ? 'Bạn'
                    : author?.displayName || 'Bạn bè'
                return (
                  <li className="feed-comment" key={comment.id}>
                    {author &&
                      (comment.authorId === currentUserId ? (
                        <FeedAvatar
                          className="feed-comment-avatar"
                          person={author}
                        />
                      ) : (
                        <Link
                          aria-label={`Xem hồ sơ của ${author.displayName || 'bạn bè'}`}
                          className="feed-profile-avatar-link"
                          to={`/people/${comment.authorId}`}
                        >
                          <FeedAvatar
                            className="feed-comment-avatar"
                            person={author}
                          />
                        </Link>
                      ))}
                    <span className="feed-comment-bubble">
                      <strong>{name}</strong>
                      <span>{comment.body}</span>
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="feed-comments-empty">
              Chưa có bình luận. Hãy bắt đầu nhé.
            </p>
          )}
          <form className="feed-comment-form" onSubmit={handleComment}>
            <input
              maxLength={500}
              onChange={(event) => setCommentDraft(event.target.value)}
              placeholder="Viết bình luận…"
              value={commentDraft}
            />
            <button
              disabled={!commentDraft.trim() || submittingComment}
              type="submit"
            >
              Gửi
            </button>
          </form>
          {commentError && (
            <p className="feed-form-error" role="alert">
              {commentError}
            </p>
          )}
        </div>
      )}
    </article>
  )
}

export default PostCard
