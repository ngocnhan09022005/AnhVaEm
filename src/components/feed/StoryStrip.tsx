import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import FeedAvatar from './FeedAvatar'
import type { FeedPerson, FeedStory } from '../../types/feed'
import { formatChatTime } from '../../lib/chat'

type StoryStripProps = {
  contacts: FeedPerson[]
  currentUser: FeedPerson
  people: Map<string, FeedPerson>
  stories: FeedStory[]
  onCreateStory: (body: string) => Promise<void>
}

function StoryStrip({
  contacts,
  currentUser,
  people,
  stories,
  onCreateStory,
}: StoryStripProps) {
  const [composerOpen, setComposerOpen] = useState(false)
  const [storyDraft, setStoryDraft] = useState('')
  const [activeStories, setActiveStories] = useState<FeedStory[] | null>(null)
  const [activeStoryIndex, setActiveStoryIndex] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const groupedStories = useMemo(() => {
    const byUser = new Map<string, FeedStory[]>()
    for (const story of stories) {
      const group = byUser.get(story.userId) ?? []
      group.push(story)
      byUser.set(story.userId, group)
    }
    return byUser
  }, [stories])

  const ownStories = groupedStories.get(currentUser.id) ?? []
  const contactsWithStories = contacts
    .filter((contact) => groupedStories.has(contact.id))
    .sort((left, right) => {
      const leftTime = new Date(
        groupedStories.get(left.id)?.[0]?.createdAt ?? 0,
      ).getTime()
      const rightTime = new Date(
        groupedStories.get(right.id)?.[0]?.createdAt ?? 0,
      ).getTime()
      return rightTime - leftTime
    })
  const contactsWithoutStories = contacts.filter(
    (contact) => !groupedStories.has(contact.id),
  )
  const friendCards = [...contactsWithStories, ...contactsWithoutStories].slice(
    0,
    3,
  )

  async function handleCreateStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = storyDraft.trim()
    if (!body || saving) return

    setSaving(true)
    setError(null)
    try {
      await onCreateStory(body)
      setStoryDraft('')
      setComposerOpen(false)
    } catch {
      setError('Chưa đăng được tin. Hãy thử lại sau.')
    } finally {
      setSaving(false)
    }
  }

  function openStories(items: FeedStory[]) {
    setActiveStories(items)
    setActiveStoryIndex(0)
  }

  const activeStory = activeStories?.[activeStoryIndex]
  const activeStoryOwner = activeStory
    ? (people.get(activeStory.userId) ?? currentUser)
    : currentUser

  return (
    <section aria-label="Tin của bạn bè" className="feed-stories-section">
      <div className="feed-section-heading">
        <div>
          <p className="page-eyebrow">Khoảnh khắc</p>
          <h2>Tin bạn bè</h2>
        </div>
        <span className="feed-stories-count">4 ô</span>
      </div>

      <div className="feed-stories-rail">
        <article className="feed-story-card feed-story-card-own">
          <button
            aria-label={ownStories.length ? 'Xem tin của bạn' : 'Tạo tin mới'}
            className="feed-story-open"
            onClick={() =>
              ownStories.length
                ? openStories(ownStories)
                : setComposerOpen(true)
            }
            type="button"
          >
            <span className="feed-story-art feed-story-art-own">
              <FeedAvatar className="feed-story-avatar" person={currentUser} />
              {!ownStories.length && (
                <span className="feed-story-plus">＋</span>
              )}
              <span className="feed-story-card-label">
                {ownStories.length ? 'Tin của bạn' : 'Thêm tin'}
              </span>
            </span>
          </button>
          {ownStories.length > 0 && (
            <button
              aria-label="Thêm tin mới"
              className="feed-story-add-small"
              onClick={() => setComposerOpen(true)}
              type="button"
            >
              ＋
            </button>
          )}
        </article>

        {friendCards.map((person) => {
          const items = groupedStories.get(person.id) ?? []
          if (!items.length) {
            return (
              <article
                aria-label={`Chưa có tin mới của ${person.displayName || 'bạn bè'}`}
                className="feed-story-card feed-story-card-empty"
                key={person.id}
              >
                <span className="feed-story-art feed-story-art-friend">
                  <Link
                    aria-label={`Xem hồ sơ của ${person.displayName || 'bạn bè'}`}
                    className="feed-story-profile-link"
                    to={`/people/${person.id}`}
                  >
                    <FeedAvatar className="feed-story-avatar" person={person} />
                  </Link>
                  <span className="feed-story-card-label">
                    {person.displayName || 'Bạn bè'} · Chưa có tin
                  </span>
                </span>
              </article>
            )
          }
          return (
            <article className="feed-story-card" key={person.id}>
              <button
                aria-label={`Xem tin của ${person.displayName || 'bạn bè'}`}
                className="feed-story-open"
                onClick={() => openStories(items)}
                type="button"
              >
                <span className="feed-story-art feed-story-art-friend">
                  <span className="feed-story-avatar-placeholder" />
                  <span className="feed-story-card-label">
                    {person.displayName || 'Bạn bè'}
                  </span>
                </span>
              </button>
              <Link
                aria-label={`Xem hồ sơ của ${person.displayName || 'bạn bè'}`}
                className="feed-story-profile-link"
                to={`/people/${person.id}`}
              >
                <FeedAvatar className="feed-story-avatar" person={person} />
              </Link>
            </article>
          )
        })}

        {Array.from({ length: Math.max(0, 3 - friendCards.length) }).map(
          (_, index) => (
            <Link
              aria-label="Kết nối thêm bạn bè"
              className="feed-story-card feed-story-card-empty"
              key={`empty-story-${index}`}
              to="/profile/connections"
            >
              <span className="feed-story-art feed-story-art-placeholder">
                <span className="feed-story-placeholder-icon">＋</span>
                <span className="feed-story-card-label">Thêm bạn</span>
              </span>
            </Link>
          ),
        )}
      </div>

      {composerOpen && (
        <div
          className="feed-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setComposerOpen(false)
          }}
        >
          <section
            aria-labelledby="feed-story-composer-title"
            aria-modal="true"
            className="feed-modal feed-story-composer"
            role="dialog"
          >
            <button
              aria-label="Đóng"
              className="feed-modal-close"
              onClick={() => setComposerOpen(false)}
              type="button"
            >
              ×
            </button>
            <p className="page-eyebrow">Chia sẻ trong 24 giờ</p>
            <h2 id="feed-story-composer-title">Thêm tin của bạn</h2>
            <form className="feed-story-form" onSubmit={handleCreateStory}>
              <textarea
                autoFocus
                maxLength={300}
                onChange={(event) => setStoryDraft(event.target.value)}
                placeholder="Bạn muốn chia sẻ khoảnh khắc gì?"
                rows={4}
                value={storyDraft}
              />
              {error && (
                <p className="feed-form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="feed-primary-button"
                disabled={!storyDraft.trim() || saving}
                type="submit"
              >
                {saving ? 'Đang đăng…' : 'Đăng tin'}
              </button>
            </form>
          </section>
        </div>
      )}

      {activeStory && activeStories && (
        <div
          className="feed-modal-backdrop feed-story-viewer-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActiveStories(null)
          }}
        >
          <section
            aria-label={`Tin của ${activeStoryOwner.displayName}`}
            aria-modal="true"
            className="feed-story-viewer"
            role="dialog"
          >
            <div className="feed-story-progress-track">
              {activeStories.map((story, index) => (
                <span
                  className={index <= activeStoryIndex ? 'is-active' : ''}
                  key={story.id}
                />
              ))}
            </div>
            <header className="feed-story-viewer-header">
              <Link
                aria-label={`Xem hồ sơ của ${activeStoryOwner.displayName || 'bạn bè'}`}
                className="feed-story-viewer-profile-link"
                to={`/people/${activeStoryOwner.id}`}
              >
                <FeedAvatar person={activeStoryOwner} />
              </Link>
              <span>
                <strong>{activeStoryOwner.displayName || 'Bạn bè'}</strong>
                <small>{formatChatTime(activeStory.createdAt)}</small>
              </span>
              <button
                aria-label="Đóng tin"
                className="feed-story-viewer-close"
                onClick={() => setActiveStories(null)}
                type="button"
              >
                ×
              </button>
            </header>
            <p className="feed-story-viewer-body">{activeStory.body}</p>
            <footer className="feed-story-viewer-controls">
              <button
                disabled={activeStoryIndex === 0}
                onClick={() => setActiveStoryIndex((index) => index - 1)}
                type="button"
              >
                Trước
              </button>
              {activeStoryIndex < activeStories.length - 1 ? (
                <button
                  onClick={() => setActiveStoryIndex((index) => index + 1)}
                  type="button"
                >
                  Tiếp
                </button>
              ) : (
                <button onClick={() => setActiveStories(null)} type="button">
                  Đóng
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
    </section>
  )
}

export default StoryStrip
