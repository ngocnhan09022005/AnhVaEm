import { useState } from 'react'
import FeedAvatar from './FeedAvatar'
import type { FeedPerson, FeedPost } from '../../types/feed'

type SharePostModalProps = {
  contacts: FeedPerson[]
  post: FeedPost
  onClose: () => void
  onShare: (contactId: string) => Promise<void>
}

function SharePostModal({
  contacts,
  post,
  onClose,
  onShare,
}: SharePostModalProps) {
  const [sharingWith, setSharingWith] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function shareTo(contactId: string) {
    setSharingWith(contactId)
    setError(null)
    try {
      await onShare(contactId)
    } catch {
      setError('Chưa chia sẻ được bài viết. Hãy thử lại sau.')
      setSharingWith(null)
    }
  }

  return (
    <div
      className="feed-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !sharingWith) onClose()
      }}
    >
      <section
        aria-labelledby="feed-share-title"
        aria-modal="true"
        className="feed-modal feed-share-modal"
        role="dialog"
      >
        <button
          aria-label="Đóng"
          className="feed-modal-close"
          disabled={Boolean(sharingWith)}
          onClick={onClose}
          type="button"
        >
          ×
        </button>
        <p className="page-eyebrow">Chia sẻ riêng tư</p>
        <h2 id="feed-share-title">Gửi bài viết qua chat</h2>
        <div className="feed-share-preview">
          <strong>{post.author.displayName || 'Bạn bè'}</strong>
          <p>{post.body}</p>
        </div>
        {error && (
          <p className="feed-form-error" role="alert">
            {error}
          </p>
        )}
        {contacts.length ? (
          <ul className="feed-share-contacts">
            {contacts.map((contact) => (
              <li key={contact.id}>
                <FeedAvatar person={contact} />
                <span>{contact.displayName || 'Bạn bè'}</span>
                <button
                  disabled={Boolean(sharingWith)}
                  onClick={() => void shareTo(contact.id)}
                  type="button"
                >
                  {sharingWith === contact.id ? 'Đang gửi…' : 'Gửi'}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="feed-share-empty">
            Bạn cần kết nối với bạn bè trước khi chia sẻ qua chat.
          </p>
        )}
      </section>
    </div>
  )
}

export default SharePostModal
