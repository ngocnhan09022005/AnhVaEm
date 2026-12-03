export type FeedPerson = {
  avatarUrl: string | null
  displayName: string
  id: string
}

export type FeedStory = {
  body: string
  createdAt: string
  expiresAt: string
  id: string
  userId: string
}

export type FeedComment = {
  authorId: string
  body: string
  createdAt: string
  id: string
  postId: string
}

export type FeedMediaType = 'image' | 'video' | 'audio'

export type FeedMedia = {
  type: FeedMediaType
  url: string
}

export type FeedMusicProvider = 'spotify' | 'youtube'

export type FeedMusic = {
  embedUrl: string
  id: string
  openUrl: string
  provider: FeedMusicProvider
}

export type FeedPost = {
  author: FeedPerson
  authorId: string
  body: string
  comments: FeedComment[]
  createdAt: string
  id: string
  isLiked: boolean
  likeCount: number
  media: FeedMedia | null
  music: FeedMusic | null
}

export type PostReportReason =
  'spam' | 'harassment' | 'inappropriate' | 'misinformation' | 'other'
