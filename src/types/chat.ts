export type ChatMessage = {
  body: string
  created_at: string
  id: string
  read_at: string | null
  recipient_id: string
  sending?: boolean
  shared_post_id: string | null
  sender_id: string
}

export type ChatContact = {
  avatar_url: string | null
  display_name: string
  id: string
}

export type ChatConversation = {
  contact: ChatContact
  lastMessage: ChatMessage | null
  unreadCount: number
}
