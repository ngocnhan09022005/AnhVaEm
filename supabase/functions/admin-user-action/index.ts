import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type ActionRequest = {
  action?: 'set_blocked' | 'delete_user'
  user_id?: string
  blocked?: boolean
  reason?: string
}

function getEnvironmentKey(
  pluralName: string,
  legacyNames: string[],
): string | undefined {
  const pluralValue = Deno.env.get(pluralName)
  if (pluralValue) {
    try {
      const namedKeys = JSON.parse(pluralValue) as Record<string, unknown>
      const defaultKey = namedKeys.default
      if (typeof defaultKey === 'string') return defaultKey
      const firstKey = Object.values(namedKeys).find(
        (value): value is string => typeof value === 'string',
      )
      if (firstKey) return firstKey
    } catch {
      // Local CLI versions may expose the legacy key as a plain string.
      return pluralValue
    }
  }
  for (const name of legacyNames) {
    const value = Deno.env.get(name)
    if (value) return value
  }
  return undefined
}

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function getUserFiles(
  client: ReturnType<typeof createClient>,
  bucket: string,
  userId: string,
  path = userId,
): Promise<string[]> {
  const files: string[] = []
  const storage = client.storage.from(bucket)

  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.list(path, { limit: 1000, offset })
    if (error) throw new Error(`storage_list_failed:${bucket}:${error.message}`)
    if (!data?.length) break

    for (const entry of data) {
      const childPath = `${path}/${entry.name}`
      if (entry.id === null) {
        files.push(...(await getUserFiles(client, bucket, userId, childPath)))
      } else {
        files.push(childPath)
      }
    }

    if (data.length < 1000) break
  }

  return files
}

async function removeUserFiles(
  client: ReturnType<typeof createClient>,
  bucket: string,
  userId: string,
) {
  const paths = await getUserFiles(client, bucket, userId)
  for (let index = 0; index < paths.length; index += 1000) {
    const { error } = await client.storage
      .from(bucket)
      .remove(paths.slice(index, index + 1000))
    if (error)
      throw new Error(`storage_remove_failed:${bucket}:${error.message}`)
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'method_not_allowed' })
  }

  const authorization = request.headers.get('Authorization')
  const projectUrl = Deno.env.get('SUPABASE_URL')
  const publishableKey = getEnvironmentKey('SUPABASE_PUBLISHABLE_KEYS', [
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_ANON_KEY',
  ])
  const serviceRoleKey = getEnvironmentKey('SUPABASE_SECRET_KEYS', [
    'SUPABASE_SECRET_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ])
  if (!authorization || !projectUrl || !publishableKey || !serviceRoleKey) {
    return jsonResponse(500, { error: 'function_configuration_missing' })
  }

  let payload: ActionRequest
  try {
    payload = await request.json()
  } catch {
    return jsonResponse(400, { error: 'invalid_json' })
  }
  if (!payload.user_id || !payload.action) {
    return jsonResponse(400, { error: 'invalid_request' })
  }

  const callerClient = createClient(projectUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: callerResult, error: callerError } =
    await callerClient.auth.getUser()
  if (callerError || !callerResult.user) {
    return jsonResponse(401, { error: 'invalid_session' })
  }

  const { data: isAdmin, error: adminError } =
    await callerClient.rpc('admin_is_admin')
  if (adminError || isAdmin !== true) {
    return jsonResponse(403, { error: 'admin_required' })
  }

  const serviceClient = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  try {
    if (payload.action === 'set_blocked') {
      if (typeof payload.blocked !== 'boolean') {
        return jsonResponse(400, { error: 'blocked_flag_required' })
      }

      if (payload.blocked) {
        const { error } = await callerClient.rpc('admin_set_user_blocked', {
          p_target_user_id: payload.user_id,
          p_blocked: true,
          p_reason: payload.reason?.slice(0, 500) ?? null,
        })
        if (error) throw new Error(error.message)
      }

      const { error: authError } =
        await serviceClient.auth.admin.updateUserById(payload.user_id, {
          ban_duration: payload.blocked ? '876000h' : 'none',
        })
      if (authError) throw new Error(`auth_ban_failed:${authError.message}`)

      if (!payload.blocked) {
        const { error } = await callerClient.rpc('admin_set_user_blocked', {
          p_target_user_id: payload.user_id,
          p_blocked: false,
          p_reason: null,
        })
        if (error) throw new Error(error.message)
      }

      return jsonResponse(200, { ok: true })
    }

    if (payload.action === 'delete_user') {
      const { data: canDelete, error: deleteCheckError } =
        await callerClient.rpc('admin_can_delete_user', {
          p_target_user_id: payload.user_id,
        })
      if (deleteCheckError) throw new Error(deleteCheckError.message)
      if (canDelete !== true)
        return jsonResponse(404, { error: 'user_not_found' })

      // Supabase Auth refuses to delete accounts that still own Storage objects.
      await removeUserFiles(serviceClient, 'avatars', payload.user_id)
      await removeUserFiles(serviceClient, 'post-media', payload.user_id)

      const { error: deleteError } = await serviceClient.auth.admin.deleteUser(
        payload.user_id,
      )
      if (deleteError)
        throw new Error(`auth_delete_failed:${deleteError.message}`)

      await serviceClient.from('admin_audit_log').insert({
        actor_id: callerResult.user.id,
        target_user_id: payload.user_id,
        action: 'user_deleted',
        details: { storage_buckets_cleaned: ['avatars', 'post-media'] },
      })

      return jsonResponse(200, { ok: true })
    }

    return jsonResponse(400, { error: 'unsupported_action' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown_error'
    return jsonResponse(400, { error: message })
  }
})
