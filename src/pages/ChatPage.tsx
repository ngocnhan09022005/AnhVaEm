import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import useAuth from '../hooks/useAuth'
import {
  formatChatTime,
  getAcceptedContacts,
  getContactLabel,
} from '../lib/chat'
import { supabase } from '../lib/supabase'
import type { ChatConversation, ChatMessage } from '../types/chat'

const messageFields =
  'id, sender_id, recipient_id, body, created_at, read_at, shared_post_id'

function ChatPage() {
  const { user } = useAuth()
  const [conversations, setConversations] = useState<ChatConversation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true

    async function loadConversations() {
      if (!supabase || !user) {
        setError('Không thể tải tin nhắn. Hãy kiểm tra cấu hình Supabase.')
        setLoading(false)
        return
      }

      setLoading(true)
      setError(null)

      try {
        const [contacts, messagesResult] = await Promise.all([
          getAcceptedContacts(user.id),
          supabase
            .from('messages')
            .select(messageFields)
            .order('created_at', { ascending: false })
            .limit(1000),
        ])

        if (messagesResult.error) throw messagesResult.error

        const messages = (messagesResult.data ?? []) as unknown as ChatMessage[]
        const conversationsByContact = new Map<string, ChatConversation>(
          contacts.map((contact) => [
            contact.id,
            { contact, lastMessage: null, unreadCount: 0 },
          ]),
        )

        for (const message of messages) {
          const contactId =
            message.sender_id === user.id
              ? message.recipient_id
              : message.sender_id
          const conversation = conversationsByContact.get(contactId)
          if (!conversation) continue

          if (!conversation.lastMessage) conversation.lastMessage = message
          if (message.recipient_id === user.id && !message.read_at) {
            conversation.unreadCount += 1
          }
        }

        if (active) {
          setConversations(
            [...conversationsByContact.values()].sort((left, right) => {
              const leftTime = left.lastMessage
                ? new Date(left.lastMessage.created_at).getTime()
                : 0
              const rightTime = right.lastMessage
                ? new Date(right.lastMessage.created_at).getTime()
                : 0
              return rightTime - leftTime
            }),
          )
        }
      } catch {
        if (active) {
          setError(
            'Không tải được hội thoại. Hãy kiểm tra kết nối và các migration Supabase.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadConversations()
    return () => {
      active = false
    }
  }, [reloadToken, user])

  useEffect(() => {
    if (!supabase || !user) return

    const channel = supabase
      .channel(`chat-list:${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        () => setReloadToken((current) => current + 1),
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [user])

  return (
    <section className="chat-list-page">
      <header className="chat-list-heading">
        <div>
          <p className="page-eyebrow">Góc nhỏ của hai người</p>
          <h1 className="page-title">Tin nhắn</h1>
        </div>
        <Link className="chat-new-button" to="/profile/connections">
          <span aria-hidden="true">＋</span>
          <span>Kết nối</span>
        </Link>
      </header>

      <p className="chat-list-intro">
        Những câu chuyện riêng tư giữa bạn và người đã kết nối.
      </p>

      {error && (
        <div className="chat-state-card chat-error" role="alert">
          <p>{error}</p>
          <button
            className="chat-retry-button"
            onClick={() => setReloadToken((current) => current + 1)}
            type="button"
          >
            Thử lại
          </button>
        </div>
      )}

      {loading ? (
        <div aria-live="polite" className="chat-state-card" role="status">
          <span className="loading-indicator" />
          <span>Đang tải cuộc trò chuyện…</span>
        </div>
      ) : conversations.length > 0 ? (
        <ul className="chat-conversation-list">
          {conversations.map((conversation) => {
            const label = getContactLabel(conversation.contact)
            const lastMessage = conversation.lastMessage
            const preview = lastMessage
              ? `${lastMessage.sender_id === user?.id ? 'Bạn: ' : ''}${lastMessage.shared_post_id ? 'Đã chia sẻ một bài viết' : lastMessage.body}`
              : 'Bắt đầu trò chuyện'

            return (
              <li
                className="chat-conversation-item"
                key={conversation.contact.id}
              >
                <Link
                  aria-label={`Xem hồ sơ của ${label}`}
                  className="chat-conversation-avatar-link"
                  to={`/people/${conversation.contact.id}`}
                >
                  <ContactAvatar
                    avatarUrl={conversation.contact.avatar_url}
                    name={label}
                  />
                </Link>
                <Link
                  className="chat-conversation-link"
                  to={`/chat/${conversation.contact.id}`}
                >
                  <span className="chat-conversation-copy">
                    <span className="chat-conversation-topline">
                      <span className="chat-contact-name">{label}</span>
                      {lastMessage && (
                        <time
                          className="chat-conversation-time"
                          dateTime={lastMessage.created_at}
                        >
                          {formatChatTime(lastMessage.created_at)}
                        </time>
                      )}
                    </span>
                    <span className="chat-conversation-bottomline">
                      <span className="chat-conversation-preview">
                        {preview}
                      </span>
                      {conversation.unreadCount > 0 && (
                        <span
                          aria-label={`${conversation.unreadCount} tin mới`}
                          className="chat-unread-badge"
                        >
                          {conversation.unreadCount > 99
                            ? '99+'
                            : conversation.unreadCount}
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        !error && (
          <div className="chat-empty-card">
            <span aria-hidden="true" className="chat-empty-heart">
              ♡
            </span>
            <h2>Chưa có cuộc trò chuyện</h2>
            <p>Kết nối với người thân hoặc bạn bè để bắt đầu nhắn tin riêng.</p>
            <Link className="chat-empty-link" to="/profile/connections">
              Đi đến trang kết nối
            </Link>
          </div>
        )
      )}
    </section>
  )
}

function ContactAvatar({
  avatarUrl,
  name,
}: {
  avatarUrl: string | null
  name: string
}) {
  return (
    <span aria-hidden="true" className="chat-contact-avatar">
      {avatarUrl ? (
        <img alt="" src={avatarUrl} />
      ) : (
        name.charAt(0).toLocaleUpperCase('vi-VN')
      )}
    </span>
  )
}

export default ChatPage
