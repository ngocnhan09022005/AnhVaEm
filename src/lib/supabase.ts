import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseClientKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const SUPABASE_CONFIG_ERROR =
  'Cấu hình Supabase còn thiếu hoặc URL chưa hợp lệ. Hãy kiểm tra .env.local.'

function isValidSupabaseUrl(value: string | undefined): value is string {
  if (
    !value ||
    value.includes('<') ||
    value.includes('>') ||
    /your-project|project-ref|placeholder|replace-with/i.test(value)
  ) {
    return false
  }

  try {
    const url = new URL(value)
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname.length > 0
    )
  } catch {
    return false
  }
}

function isConfiguredClientKey(value: string | undefined): value is string {
  return Boolean(value && !/your-|placeholder|replace-with|<|>/i.test(value))
}

export const supabase =
  isValidSupabaseUrl(supabaseUrl) && isConfiguredClientKey(supabaseClientKey)
    ? createClient(supabaseUrl, supabaseClientKey)
    : null
