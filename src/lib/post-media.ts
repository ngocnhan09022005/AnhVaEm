import type { FeedMediaType } from '../types/feed'

export const MAX_POST_MEDIA_SIZE = 50 * 1024 * 1024

const mediaFormats: Record<string, { extension: string; type: FeedMediaType }> =
  {
    'audio/aac': { type: 'audio', extension: 'aac' },
    'audio/flac': { type: 'audio', extension: 'flac' },
    'audio/mp4': { type: 'audio', extension: 'm4a' },
    'audio/mpeg': { type: 'audio', extension: 'mp3' },
    'audio/ogg': { type: 'audio', extension: 'ogg' },
    'audio/3gpp': { type: 'audio', extension: '3gp' },
    'audio/wav': { type: 'audio', extension: 'wav' },
    'audio/webm': { type: 'audio', extension: 'webm' },
    'audio/x-m4a': { type: 'audio', extension: 'm4a' },
    'audio/x-wav': { type: 'audio', extension: 'wav' },
    'image/avif': { type: 'image', extension: 'avif' },
    'image/gif': { type: 'image', extension: 'gif' },
    'image/jpeg': { type: 'image', extension: 'jpg' },
    'image/png': { type: 'image', extension: 'png' },
    'image/webp': { type: 'image', extension: 'webp' },
    'video/mp4': { type: 'video', extension: 'mp4' },
    'video/ogg': { type: 'video', extension: 'ogv' },
    'video/quicktime': { type: 'video', extension: 'mov' },
    'video/webm': { type: 'video', extension: 'webm' },
  }

export function getPostMediaFormat(mimeType: string) {
  const normalizedMimeType = mimeType.split(';', 1)[0].trim().toLowerCase()
  return mediaFormats[normalizedMimeType] ?? null
}

export function getPostMediaError(file: File): string | null {
  if (file.size > MAX_POST_MEDIA_SIZE) {
    return 'Tệp đính kèm tối đa 50 MB. Hãy chọn tệp nhỏ hơn.'
  }
  if (!getPostMediaFormat(file.type)) {
    return 'Định dạng này chưa được hỗ trợ. Hãy chọn ảnh, video hoặc âm thanh phổ biến.'
  }
  return null
}
