import type { FeedMusic } from '../../types/feed'

function FeedMusicPlayer({ music }: { music: FeedMusic }) {
  const providerName = music.provider === 'youtube' ? 'YouTube' : 'Spotify'

  return (
    <section
      aria-label={`Nhạc đi kèm trên ${providerName}`}
      className={`feed-music-player feed-music-player-${music.provider}`}
    >
      <p className="feed-music-label">
        <span aria-hidden="true">♫</span> Nhạc đi kèm · {providerName}
      </p>
      <iframe
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture; web-share"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        src={music.embedUrl}
        title={`Trình phát nhạc ${providerName}`}
      />
      <a href={music.openUrl} rel="noreferrer" target="_blank">
        Mở trên {providerName}
      </a>
    </section>
  )
}

export default FeedMusicPlayer
