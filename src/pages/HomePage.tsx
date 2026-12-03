import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import PostComposer from '../components/feed/PostComposer'
import PostCard from '../components/feed/PostCard'
import SharePostModal from '../components/feed/SharePostModal'
import StoryStrip from '../components/feed/StoryStrip'
import useAuth from '../hooks/useAuth'
import { formatChatTime, getAcceptedContacts } from '../lib/chat'
import { getPostMediaError, getPostMediaFormat } from '../lib/post-media'
import { getFeedMusic } from '../lib/post-music'
import { supabase } from '../lib/supabase'
import type {
  FeedComment,
  FeedMediaType,
  FeedPerson,
  FeedPost,
  FeedStory,
  PostReportReason,
} from '../types/feed'
import '../feed.css'

type ProfileRow = {
  avatar_path: string | null
  avatar_url: string | null
  display_name: string
  id: string
}

type PostRow = {
  author_id: string
  body: string
  created_at: string
  id: string
  media_path: string | null
  media_type: string | null
  music_id: string | null
  music_provider: string | null
}

type StoryRow = {
  body: string
  created_at: string
  expires_at: string
  id: string
  user_id: string
}

type CommentRow = {
  author_id: string
  body: string
  created_at: string
  id: string
  post_id: string
}

type LikeRow = {
  post_id: string
  user_id: string
}

const SIGNED_URL_LIFETIME_SECONDS = 60 * 60

function isFeedMediaType(value: string | null): value is FeedMediaType {
  return value === 'image' || value === 'video' || value === 'audio'
}

function createPostId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()

  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function getPostErrorMessage(error: unknown): string {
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

  if (code === '42703' || code === 'PGRST204' || code === 'PGRST205') {
    return 'Cơ sở dữ liệu chưa có cột ảnh/video/nhạc. Hãy chạy migration 20261203000000_post_media_attachments.sql và 20261203000100_post_music.sql trong Supabase SQL Editor.'
  }
  if (code === '42501') {
    return 'Supabase chưa cấp quyền lưu nhạc cho bài viết. Hãy chạy migration 20261203000100_post_music.sql trong Supabase SQL Editor.'
  }
  if (message.includes('bucket not found')) {
    return 'Chưa có kho lưu tệp bài viết. Hãy chạy migration 20261203000000_post_media_attachments.sql.'
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'Không thể kết nối máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  }
  return 'Chưa đăng được bài viết. Hãy thử lại sau.'
}

function HomePage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const userId = user?.id
  const [people, setPeople] = useState<Map<string, FeedPerson>>(new Map())
  const [contacts, setContacts] = useState<FeedPerson[]>([])
  const [posts, setPosts] = useState<FeedPost[]>([])
  const [stories, setStories] = useState<FeedStory[]>([])
  const [loading, setLoading] = useState(true)
  const [posting, setPosting] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [sharingPost, setSharingPost] = useState<FeedPost | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const refreshTimerRef = useRef<number | null>(null)

  useEffect(() => {
    let active = true

    async function loadFeed() {
      if (!supabase || !userId) {
        setLoadError(
          'Không thể tải bảng tin. Hãy kiểm tra đăng nhập và cấu hình Supabase.',
        )
        setLoading(false)
        return
      }

      setLoading(true)
      setLoadError(null)

      try {
        const acceptedContacts = await getAcceptedContacts(userId)
        const userIds = [
          ...new Set([
            userId,
            ...acceptedContacts.map((contact) => contact.id),
          ]),
        ]
        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select('id, display_name, avatar_url, avatar_path')
          .in('id', userIds)
        if (profileError) throw profileError

        const profileRows = (profileData ?? []) as unknown as ProfileRow[]
        const peopleRows = await Promise.all(
          profileRows.map(async (profile): Promise<FeedPerson> => {
            let avatarUrl = profile.avatar_url
            if (profile.avatar_path) {
              const { data: signedData } = await supabase.storage
                .from('avatars')
                .createSignedUrl(
                  profile.avatar_path,
                  SIGNED_URL_LIFETIME_SECONDS,
                )
              if (signedData?.signedUrl) avatarUrl = signedData.signedUrl
            }
            return {
              id: profile.id,
              displayName: profile.display_name,
              avatarUrl,
            }
          }),
        )
        const peopleById = new Map(
          peopleRows.map((person) => [person.id, person]),
        )

        const [postResult, storyResult] = await Promise.all([
          supabase
            .from('posts')
            .select(
              'id, author_id, body, created_at, media_path, media_type, music_provider, music_id',
            )
            .in('author_id', userIds)
            .order('created_at', { ascending: false })
            .limit(80),
          supabase
            .from('stories')
            .select('id, user_id, body, created_at, expires_at')
            .in('user_id', userIds)
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false }),
        ])
        if (postResult.error) throw postResult.error
        if (storyResult.error) throw storyResult.error

        const postRows = (postResult.data ?? []) as unknown as PostRow[]
        const storyRows = (storyResult.data ?? []) as unknown as StoryRow[]
        const postIds = postRows.map((post) => post.id)

        let commentRows: CommentRow[] = []
        let likeRows: LikeRow[] = []
        if (postIds.length > 0) {
          const [commentResult, likeResult] = await Promise.all([
            supabase
              .from('post_comments')
              .select('id, post_id, author_id, body, created_at')
              .in('post_id', postIds)
              .order('created_at', { ascending: true }),
            supabase
              .from('post_likes')
              .select('post_id, user_id')
              .in('post_id', postIds),
          ])
          if (commentResult.error) throw commentResult.error
          if (likeResult.error) throw likeResult.error
          commentRows = (commentResult.data ?? []) as unknown as CommentRow[]
          likeRows = (likeResult.data ?? []) as unknown as LikeRow[]
        }

        const commentsByPost = new Map<string, FeedComment[]>()
        for (const comment of commentRows) {
          const group = commentsByPost.get(comment.post_id) ?? []
          group.push({
            id: comment.id,
            postId: comment.post_id,
            authorId: comment.author_id,
            body: comment.body,
            createdAt: comment.created_at,
          })
          commentsByPost.set(comment.post_id, group)
        }

        const likesByPost = new Map<string, LikeRow[]>()
        for (const like of likeRows) {
          const group = likesByPost.get(like.post_id) ?? []
          group.push(like)
          likesByPost.set(like.post_id, group)
        }

        const postMediaPaths = [
          ...new Set(
            postRows
              .filter(
                (post) => post.media_path && isFeedMediaType(post.media_type),
              )
              .map((post) => post.media_path as string),
          ),
        ]
        const mediaUrls = new Map<string, string>()
        if (postMediaPaths.length > 0) {
          const { data } = await supabase.storage
            .from('post-media')
            .createSignedUrls(postMediaPaths, SIGNED_URL_LIFETIME_SECONDS)
          for (const item of data ?? []) {
            if (item.path && item.signedUrl && !item.error) {
              mediaUrls.set(item.path, item.signedUrl)
            }
          }
        }

        const loadedPosts: FeedPost[] = postRows.map((post) => {
          const author = peopleById.get(post.author_id) ?? {
            id: post.author_id,
            displayName: 'Thành viên',
            avatarUrl: null,
          }
          const likes = likesByPost.get(post.id) ?? []
          let media: FeedPost['media'] = null
          if (post.media_path && isFeedMediaType(post.media_type)) {
            const signedUrl = mediaUrls.get(post.media_path)
            if (signedUrl) {
              media = { type: post.media_type, url: signedUrl }
            }
          }

          return {
            id: post.id,
            authorId: post.author_id,
            author,
            body: post.body,
            createdAt: post.created_at,
            comments: commentsByPost.get(post.id) ?? [],
            likeCount: likes.length,
            isLiked: likes.some((like) => like.user_id === userId),
            media,
            music: getFeedMusic(post.music_provider, post.music_id),
          }
        })

        if (!active) return
        setPeople(peopleById)
        setContacts(
          acceptedContacts
            .map((contact) => peopleById.get(contact.id))
            .filter((contact): contact is FeedPerson => Boolean(contact)),
        )
        setPosts(loadedPosts)
        setStories(
          storyRows.map((story) => ({
            id: story.id,
            userId: story.user_id,
            body: story.body,
            createdAt: story.created_at,
            expiresAt: story.expires_at,
          })),
        )
      } catch {
        if (active) {
          setLoadError(
            'Không tải được bảng tin. Hãy kiểm tra migration 20261202001000_social_feed.sql, 20261203000000_post_media_attachments.sql và 20261203000100_post_music.sql trong Supabase SQL Editor.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadFeed()
    return () => {
      active = false
    }
  }, [reloadToken, userId])

  useEffect(() => {
    if (!supabase || !userId) return

    function scheduleReload() {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
      }
      refreshTimerRef.current = window.setTimeout(() => {
        setReloadToken((current) => current + 1)
      }, 180)
    }

    const channel = supabase
      .channel(`social-feed:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'posts' },
        scheduleReload,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stories' },
        scheduleReload,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_comments' },
        scheduleReload,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_likes' },
        scheduleReload,
      )
      .subscribe()

    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
      }
      void supabase.removeChannel(channel)
    }
  }, [userId])

  const currentUser = useMemo<FeedPerson>(() => {
    if (userId && people.has(userId)) return people.get(userId)!
    return {
      id: userId ?? '',
      displayName: user?.email?.split('@')[0] ?? 'Bạn',
      avatarUrl: null,
    }
  }, [people, user?.email, userId])

  async function handleCreatePost(
    body: string,
    mediaFile: File | null,
    music: FeedPost['music'],
  ): Promise<boolean> {
    if ((!body && !mediaFile && !music) || !supabase || !userId || posting) {
      return false
    }

    const mediaError = mediaFile ? getPostMediaError(mediaFile) : null
    const mediaFormat = mediaFile ? getPostMediaFormat(mediaFile.type) : null
    if (mediaError || (mediaFile && !mediaFormat)) {
      setActionError(mediaError ?? 'Định dạng tệp đính kèm chưa được hỗ trợ.')
      return false
    }

    setPosting(true)
    setActionError(null)
    setNotice(null)
    let mediaPath: string | null = null
    try {
      const postId = createPostId()
      if (mediaFile && mediaFormat) {
        mediaPath = `${userId}/${postId}.${mediaFormat.extension}`
        const { error: uploadError } = await supabase.storage
          .from('post-media')
          .upload(mediaPath, mediaFile, {
            cacheControl: '3600',
            contentType: mediaFile.type.split(';', 1)[0].trim().toLowerCase(),
            upsert: false,
          })
        if (uploadError) throw uploadError
      }

      const { error: insertError } = await supabase.from('posts').insert({
        id: postId,
        author_id: userId,
        body,
        media_path: mediaPath,
        media_type: mediaFormat?.type ?? null,
        music_provider: music?.provider ?? null,
        music_id: music?.id ?? null,
      })
      if (insertError) throw insertError

      setNotice('Bài viết đã được đăng.')
      setReloadToken((current) => current + 1)
      return true
    } catch (error) {
      if (mediaPath) {
        try {
          await supabase.storage.from('post-media').remove([mediaPath])
        } catch {
          // Best effort cleanup if the post insert failed after upload.
        }
      }
      setActionError(getPostErrorMessage(error))
      return false
    } finally {
      setPosting(false)
    }
  }

  async function handleCreateStory(body: string) {
    if (!supabase || !userId) throw new Error('Supabase is not configured')
    const { error } = await supabase
      .from('stories')
      .insert({ user_id: userId, body })
    if (error) throw error
    setReloadToken((current) => current + 1)
  }

  async function handleAddComment(postId: string, body: string) {
    if (!supabase || !userId) throw new Error('Supabase is not configured')
    const { error } = await supabase
      .from('post_comments')
      .insert({ post_id: postId, author_id: userId, body })
    if (error) throw error
    setReloadToken((current) => current + 1)
  }

  async function handleReportPost(
    postId: string,
    reason: PostReportReason,
    details: string,
  ) {
    if (!supabase || !userId) throw new Error('Chưa đăng nhập.')
    const { error } = await supabase.from('post_reports').insert({
      post_id: postId,
      reporter_id: userId,
      reason,
      details,
    })
    if (error?.code === '23505') {
      setNotice('Bạn đã gửi báo cáo cho bài viết này rồi.')
      return
    }
    if (error) throw error
    setNotice('Báo cáo đã được gửi để quản trị viên xem xét.')
  }

  async function handleToggleLike(post: FeedPost) {
    if (!supabase || !userId) return
    setActionError(null)
    setPosts((current) =>
      current.map((item) =>
        item.id === post.id
          ? {
              ...item,
              isLiked: !item.isLiked,
              likeCount: Math.max(0, item.likeCount + (item.isLiked ? -1 : 1)),
            }
          : item,
      ),
    )

    try {
      const result = post.isLiked
        ? await supabase
            .from('post_likes')
            .delete()
            .eq('post_id', post.id)
            .eq('user_id', userId)
        : await supabase
            .from('post_likes')
            .insert({ post_id: post.id, user_id: userId })
      if (result.error) throw result.error
    } catch {
      setPosts((current) =>
        current.map((item) =>
          item.id === post.id
            ? {
                ...item,
                isLiked: post.isLiked,
                likeCount: Math.max(
                  0,
                  item.likeCount + (post.isLiked ? 1 : -1),
                ),
              }
            : item,
        ),
      )
      setActionError('Chưa cập nhật được lượt thả tim. Hãy thử lại.')
    }
  }

  async function handleSharePost(contactId: string) {
    if (!supabase || !userId || !sharingPost) {
      throw new Error('Không thể chia sẻ bài viết')
    }
    const authorName = sharingPost.author.displayName || 'bạn bè'
    const body = sharingPost.body.trim()
      ? `Bài viết của ${authorName}:\n\n${sharingPost.body}`
      : sharingPost.media && sharingPost.music
        ? `Bài đăng của ${authorName} có tệp đính kèm và nhạc.`
        : sharingPost.media
          ? `Bài đăng của ${authorName} có tệp đính kèm.`
          : `Bài đăng của ${authorName} có nhạc đi kèm.`
    const { error } = await supabase.from('messages').insert({
      sender_id: userId,
      recipient_id: contactId,
      body,
      shared_post_id: sharingPost.id,
    })
    if (error) throw error
    const recipient = contacts.find((contact) => contact.id === contactId)
    setSharingPost(null)
    setNotice(
      `Đã chia sẻ bài viết${recipient ? ` với ${recipient.displayName}` : ''}.`,
    )
    navigate(`/chat/${contactId}`)
  }

  return (
    <section className="feed-page">
      <header className="feed-page-heading">
        <div>
          <p className="page-eyebrow">Không gian của chúng mình</p>
          <h1 className="page-title">Bảng tin</h1>
        </div>
      </header>

      <div className="feed-shortcuts">
        <p>Những điều nhỏ bé bạn bè muốn chia sẻ.</p>
      </div>

      {loadError && (
        <div className="feed-error" role="alert">
          <span>{loadError}</span>
          <button
            onClick={() => setReloadToken((current) => current + 1)}
            type="button"
          >
            Thử lại
          </button>
        </div>
      )}
      {actionError && (
        <p className="feed-error" role="alert">
          {actionError}
        </p>
      )}
      {notice && (
        <p className="feed-notice" role="status">
          {notice}
        </p>
      )}

      <StoryStrip
        contacts={contacts}
        currentUser={currentUser}
        people={people}
        stories={stories}
        onCreateStory={handleCreateStory}
      />

      <PostComposer
        currentUser={currentUser}
        onSubmit={handleCreatePost}
        posting={posting}
      />

      <section aria-label="Bài viết mới" className="feed-posts-section">
        <div className="feed-section-heading feed-posts-heading">
          <div>
            <p className="page-eyebrow">Gần gũi mỗi ngày</p>
            <h2>Bài viết của bạn bè</h2>
          </div>
          <span
            aria-label={`Cập nhật ${formatChatTime(new Date().toISOString())}`}
          >
            Mới nhất
          </span>
        </div>

        {loading ? (
          <div aria-live="polite" className="feed-loading" role="status">
            <span className="loading-indicator" />
            <span>Đang tải bài viết…</span>
          </div>
        ) : posts.length ? (
          <div className="feed-post-list">
            {posts.map((post) => (
              <PostCard
                currentUserId={userId ?? ''}
                key={post.id}
                people={people}
                post={post}
                onAddComment={handleAddComment}
                onReport={handleReportPost}
                onShare={setSharingPost}
                onToggleLike={(item) => void handleToggleLike(item)}
              />
            ))}
          </div>
        ) : (
          <div className="feed-empty-state">
            <span aria-hidden="true">♡</span>
            <h2>Bảng tin đang chờ điều đầu tiên</h2>
            <p>
              Khi bạn bè đăng bài, bài viết sẽ xuất hiện ở đây. Bạn cũng có thể
              chia sẻ điều gì đó bằng khung đăng bài phía trên.
            </p>
            {!contacts.length && (
              <Link className="feed-empty-link" to="/profile/connections">
                Kết nối với bạn bè
              </Link>
            )}
          </div>
        )}
      </section>

      {sharingPost && (
        <SharePostModal
          contacts={contacts}
          post={sharingPost}
          onClose={() => setSharingPost(null)}
          onShare={handleSharePost}
        />
      )}
    </section>
  )
}

export default HomePage
