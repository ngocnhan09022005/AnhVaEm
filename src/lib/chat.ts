import { supabase } from './supabase'
import type { ChatContact } from '../types/chat'

type ConnectionRow = {
  addressee_id: string
  requester_id: string
  status: string
}

export async function getAcceptedContacts(
  userId: string,
): Promise<ChatContact[]> {
  if (!supabase) throw new Error('Chưa cấu hình Supabase.')

  const [outgoingResult, incomingResult] = await Promise.all([
    supabase
      .from('connections')
      .select('requester_id, addressee_id, status')
      .eq('requester_id', userId)
      .eq('status', 'accepted'),
    supabase
      .from('connections')
      .select('requester_id, addressee_id, status')
      .eq('addressee_id', userId)
      .eq('status', 'accepted'),
  ])

  if (outgoingResult.error) throw outgoingResult.error
  if (incomingResult.error) throw incomingResult.error

  const connections = [
    ...(outgoingResult.data ?? []),
    ...(incomingResult.data ?? []),
  ] as unknown as ConnectionRow[]
  const contactIds = [
    ...new Set(
      connections.map((connection) =>
        connection.requester_id === userId
          ? connection.addressee_id
          : connection.requester_id,
      ),
    ),
  ]

  if (contactIds.length === 0) return []

  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, avatar_url')
    .in('id', contactIds)

  if (error) throw error

  return (data ?? []) as unknown as ChatContact[]
}

export function formatChatTime(timestamp: string): string {
  const date = new Date(timestamp)
  const today = new Date()
  const isToday = date.toDateString() === today.toDateString()

  return new Intl.DateTimeFormat(
    'vi-VN',
    isToday
      ? { hour: '2-digit', minute: '2-digit' }
      : { day: 'numeric', month: 'numeric' },
  ).format(date)
}

export function getContactLabel(contact: ChatContact): string {
  return contact.display_name.trim() || `Thành viên ${contact.id.slice(0, 8)}`
}
