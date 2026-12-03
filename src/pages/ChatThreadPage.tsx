import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import useAuth from '../hooks/useAuth'
import {
  formatChatTime,
  getAcceptedContacts,
  getContactLabel,
} from '../lib/chat'
import { supabase } from '../lib/supabase'
import type { ChatContact, ChatMessage } from '../types/chat'

const messageFields =
  'id, sender_id, recipient_id, body, created_at, read_at, shared_post_id'

type RealtimePayload = {
  eventType: string
  new: ChatMessage
}

type RealtimeState = 'connecting' | 'connected' | 'disconnected'

function ChatThreadPage() {
  const { recipientId = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const userId = user?.id
  const [contact, setContact] = useState<ChatContact | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [realtimeError, setRealtimeError] = useState<string | null>(null)
  const [realtimeState, setRealtimeState] =
    useState<RealtimeState>('connecting')
  const listRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const markingReadRef = useRef(false)
  const markAgainRef = useRef(false)
  const didInitialScrollRef = useRef(false)

  const markIncomingAsRead = useCallback(async () => {
    if (!supabase || !userId || !recipientId) return
    if (markingReadRef.current) {
      markAgainRef.current = true
      return
    }

    markingReadRef.current = true
    try {
      do {
        markAgainRef.current = false
        const { error: updateError } = await supabase
          .from('messages')
          .update({ read_at: new Date().toISOString() })
          .eq('sender_id', recipientId)
          .eq('recipient_id', userId)
          .is('read_at', null)

        if (updateError) throw updateError
      } while (markAgainRef.current)
    } catch {
      setError(
        'Không cập nhật được trạng thái đã xem. Hãy thử tải lại cuộc trò chuyện.',
      )
    } finally {
      markingReadRef.current = false
    }
  }, [recipientId, userId])

  useEffect(() => {
    let active = true

    async function loadThread() {
      if (!supabase || !userId) {
        setError('Không thể tải tin nhắn. Hãy kiểm tra cấu hình Supabase.')
        setLoading(false)
        return
      }

      setLoading(true)
      setError(null)

      try {
        const contacts = await getAcceptedContacts(userId)
        const selectedContact = contacts.find((item) => item.id === recipientId)
        if (!selectedContact) {
          if (active) {
            setError('Bạn chỉ có thể trò chuyện với người đã kết nối.')
            setLoading(false)
            navigate('/chat', { replace: true })
          }
          return
        }

        const [sentResult, receivedResult] = await Promise.all([
          supabase
            .from('messages')
            .select(messageFields)
            .eq('sender_id', userId)
            .eq('recipient_id', recipientId)
            .order('created_at', { ascending: false })
            .limit(500),
          supabase
            .from('messages')
            .select(messageFields)
            .eq('sender_id', recipientId)
            .eq('recipient_id', userId)
            .order('created_at', { ascending: false })
            .limit(500),
        ])

        if (sentResult.error) throw sentResult.error
        if (receivedResult.error) throw receivedResult.error

        const threadMessages = [
          ...((sentResult.data ?? []) as unknown as ChatMessage[]),
          ...((receivedResult.data ?? []) as unknown as ChatMessage[]),
        ].sort(
          (left, right) =>
            new Date(left.created_at).getTime() -
            new Date(right.created_at).getTime(),
        )

        if (!active) return
        setContact(selectedContact)
        setMessages(threadMessages)
        void markIncomingAsRead()
      } catch {
        if (active) {
          setError(
            'Không tải được tin nhắn. Hãy kiểm tra kết nối và các migration Supabase.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadThread()
    return () => {
      active = false
    }
  }, [markIncomingAsRead, navigate, recipientId, userId])

  useEffect(() => {
    if (!supabase || !userId || !recipientId) return

    const channel = supabase
      .channel(`chat-thread:${userId}:${recipientId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          const change = payload as unknown as RealtimePayload
          if (change.eventType === 'DELETE') return
          const message = change.new
          const isThisConversation =
            (message.sender_id === userId &&
              message.recipient_id === recipientId) ||
            (message.sender_id === recipientId &&
              message.recipient_id === userId)
          if (!isThisConversation) return

          setMessages((current) => {
            const existingIndex = current.findIndex(
              (item) => item.id === message.id,
            )
            if (existingIndex < 0) {
              return [...current, message].sort(
                (left, right) =>
                  new Date(left.created_at).getTime() -
                  new Date(right.created_at).getTime(),
              )
            }

            const updated = [...current]
            updated[existingIndex] = { ...updated[existingIndex], ...message }
            return updated
          })

          if (
            change.eventType === 'INSERT' &&
            message.sender_id === recipientId &&
            message.recipient_id === userId
          ) {
            void markIncomingAsRead()
          }
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeState('connected')
          setRealtimeError(null)
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeState('disconnected')
          setRealtimeError(
            'Mất kết nối realtime. Tin nhắn mới có thể cập nhật chậm.',
          )
        }
      })

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [markIncomingAsRead, recipientId, userId])

  useEffect(() => {
    if (!endRef.current) return
    endRef.current.scrollIntoView({
      behavior: didInitialScrollRef.current ? 'smooth' : 'auto',
      block: 'end',
    })
    didInitialScrollRef.current = true
  }, [messages, loading])

  useEffect(() => {
    const textarea = inputRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`
  }, [draft])

  function handleDraftChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setDraft(event.currentTarget.value)
  }

  function handleInputFocus() {
    window.setTimeout(() => {
      inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      if (listRef.current)
        listRef.current.scrollTop = listRef.current.scrollHeight
    }, 250)
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !supabase || !userId || sending) return

    const optimisticId = `pending-${Date.now()}-${Math.random().toString(16).slice(2)}`
    const optimisticMessage: ChatMessage = {
      id: optimisticId,
      sender_id: userId,
      recipient_id: recipientId,
      body,
      created_at: new Date().toISOString(),
      read_at: null,
      shared_post_id: null,
      sending: true,
    }

    setMessages((current) => [...current, optimisticMessage])
    setDraft('')
    setSending(true)
    setError(null)
    try {
      const { data, error: insertError } = await supabase
        .from('messages')
        .insert({ sender_id: userId, recipient_id: recipientId, body })
        .select(messageFields)
        .single()

      if (insertError) throw insertError
      const sentMessage = data as unknown as ChatMessage
      setMessages((current) => {
        const withoutOptimistic = current.filter(
          (message) => message.id !== optimisticId,
        )
        if (
          withoutOptimistic.some((message) => message.id === sentMessage.id)
        ) {
          return withoutOptimistic
        }
        return [...withoutOptimistic, sentMessage].sort(
          (left, right) =>
            new Date(left.created_at).getTime() -
            new Date(right.created_at).getTime(),
        )
      })
    } catch {
      setMessages((current) =>
        current.filter((message) => message.id !== optimisticId),
      )
      setDraft((current) => current || body)
      setError('Gửi tin nhắn chưa thành công. Vui lòng thử lại.')
    } finally {
      setSending(false)
    }
  }

  const contactName = contact ? getContactLabel(contact) : 'Cuộc trò chuyện'

  return (
    <section
      aria-label={`Trò chuyện với ${contactName}`}
      className="chat-thread-page"
    >
      <header className="chat-thread-header">
        <Link
          aria-label="Quay lại danh sách tin nhắn"
          className="chat-back-button"
          to="/chat"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="m15 18-6-6 6-6M9 12h12" />
          </svg>
        </Link>
        <Link
          aria-label={`Xem hồ sơ của ${contactName}`}
          className="chat-thread-avatar chat-thread-avatar-link"
          to={`/people/${recipientId}`}
        >
          {contact?.avatar_url ? (
            <img alt="" src={contact.avatar_url} />
          ) : (
            contactName.charAt(0).toLocaleUpperCase('vi-VN')
          )}
        </Link>
        <span className="chat-thread-person">
          <span className="chat-thread-name">{contactName}</span>
          <span className="chat-thread-status">
            <span
              className={`chat-status-dot${
                realtimeState === 'connected' ? '' : ' is-offline'
              }`}
            />
            {realtimeState === 'connected'
              ? 'Tin nhắn tức thời'
              : realtimeState === 'connecting'
                ? 'Đang kết nối…'
                : 'Đang kết nối lại…'}
          </span>
        </span>
      </header>

      <div aria-live="polite" className="chat-thread-notices">
        {realtimeError && <p className="chat-inline-notice">{realtimeError}</p>}
        {error && (
          <p className="chat-inline-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div aria-label="Tin nhắn" className="chat-message-list" ref={listRef}>
        {loading ? (
          <div aria-live="polite" className="chat-thread-loading" role="status">
            <span className="loading-indicator" />
            <span>Đang mở cuộc trò chuyện…</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="chat-thread-empty">
            <span aria-hidden="true">♡</span>
            <p>Gửi lời chào đầu tiên để bắt đầu câu chuyện nhé.</p>
          </div>
        ) : (
          <ol className="chat-message-stack">
            {messages.map((message) => {
              const isMine = message.sender_id === userId
              return (
                <li
                  className={`chat-message-row${isMine ? ' is-mine' : ''}`}
                  key={message.id}
                >
                  <article className={`chat-bubble${isMine ? ' is-mine' : ''}`}>
                    {message.shared_post_id && (
                      <span className="chat-shared-post-label">
                        Bài viết được chia sẻ
                      </span>
                    )}
                    <p>{message.body}</p>
                    <div className="chat-bubble-meta">
                      <time dateTime={message.created_at}>
                        {formatChatTime(message.created_at)}
                      </time>
                      {isMine && (
                        <span className={message.read_at ? 'is-read' : ''}>
                          {message.sending
                            ? 'Đang gửi…'
                            : message.read_at
                              ? 'Đã xem'
                              : 'Đã gửi'}
                        </span>
                      )}
                    </div>
                  </article>
                </li>
              )
            })}
          </ol>
        )}
        <div aria-hidden="true" ref={endRef} />
      </div>

      <form
        className="chat-composer"
        onSubmit={(event) => void handleSend(event)}
      >
        <textarea
          aria-label="Soạn tin nhắn"
          autoComplete="off"
          className="chat-composer-input"
          maxLength={5000}
          onChange={handleDraftChange}
          onFocus={handleInputFocus}
          placeholder="Viết điều gì đó…"
          ref={inputRef}
          rows={1}
          value={draft}
        />
        <button
          aria-label="Gửi tin nhắn"
          className="chat-send-button"
          disabled={!draft.trim() || sending || loading}
          type="submit"
        >
          {sending ? (
            <span aria-hidden="true" className="chat-send-spinner" />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="m21 3-7.2 18-3.9-7.9L2 9.2 21 3Z" />
              <path d="M10 13 21 3" />
            </svg>
          )}
        </button>
      </form>
    </section>
  )
}

export default ChatThreadPage
