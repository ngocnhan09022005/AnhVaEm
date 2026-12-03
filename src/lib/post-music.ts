import type { FeedMusic, FeedMusicProvider } from '../types/feed'

const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/
const spotifyIdPattern = /^[A-Za-z0-9]{22}$/
const youtubeHosts = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
])

function createFeedMusic(
  provider: FeedMusicProvider,
  id: string,
): FeedMusic | null {
  if (provider === 'youtube' && youtubeIdPattern.test(id)) {
    return {
      provider,
      id,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
      openUrl: `https://www.youtube.com/watch?v=${id}`,
    }
  }

  if (provider === 'spotify' && spotifyIdPattern.test(id)) {
    return {
      provider,
      id,
      embedUrl: `https://open.spotify.com/embed/track/${id}?utm_source=generator`,
      openUrl: `https://open.spotify.com/track/${id}`,
    }
  }

  return null
}

export function parseFeedMusicUrl(value: string): FeedMusic | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }

  if (url.protocol !== 'https:') return null
  const hostname = url.hostname.toLowerCase()

  if (youtubeHosts.has(hostname)) {
    const pathSegments = url.pathname.split('/').filter(Boolean)
    const videoId =
      hostname === 'youtu.be'
        ? pathSegments[0]
        : (url.searchParams.get('v') ??
          (['embed', 'shorts', 'live'].includes(pathSegments[0] ?? '')
            ? pathSegments[1]
            : undefined))
    return videoId ? createFeedMusic('youtube', videoId) : null
  }

  if (hostname === 'open.spotify.com') {
    const pathSegments = url.pathname.split('/').filter(Boolean)
    const trackIndex = pathSegments.indexOf('track')
    const trackId = trackIndex < 0 ? undefined : pathSegments[trackIndex + 1]
    return trackId ? createFeedMusic('spotify', trackId) : null
  }

  return null
}

export function getFeedMusic(
  provider: string | null,
  id: string | null,
): FeedMusic | null {
  if (!id || (provider !== 'youtube' && provider !== 'spotify')) return null
  return createFeedMusic(provider, id)
}
