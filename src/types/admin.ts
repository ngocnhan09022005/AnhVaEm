export type AdminOverview = {
  active_last_24h: number
  blocked_users: number
  pending_reports: number
  total_likes: number
  total_missions: number
  total_posts: number
  total_users: number
}

export type AdminUser = {
  bio: string
  block_reason: string
  created_at: string
  display_name: string
  email: string | null
  is_blocked: boolean
  last_active_at: string | null
  level: number
  likes_given: number
  likes_received: number
  posts_count: number
  shares_received: number
  shares_sent: number
  total_active_seconds: number
  user_id: string
  xp: number
}

export type AdminReport = {
  created_at: string
  details: string
  post_author_id: string | null
  post_author_name: string
  post_body: string
  post_id: string | null
  reason: 'spam' | 'harassment' | 'inappropriate' | 'misinformation' | 'other'
  reporter_email: string | null
  reporter_id: string
  reporter_name: string
  report_id: string
  resolution_action: 'hide' | 'dismiss' | 'restore' | null
  resolution_note: string
  status: 'pending' | 'resolved' | 'dismissed'
}

export type AdminMission = {
  cadence: 'once' | 'daily'
  claim_rule: 'daily_chat' | 'share_location' | 'update_bio' | 'admin_grant'
  code: string
  description: string
  id: string
  is_active: boolean
  sort_order: number
  title: string
  xp_reward: number
}
