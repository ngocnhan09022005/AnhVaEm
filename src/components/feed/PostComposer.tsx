import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import FeedAvatar from './FeedAvatar'
import FeedMusicPlayer from './FeedMusicPlayer'
import {
  getPostMediaError,
  getPostMediaFormat,
  MAX_POST_MEDIA_SIZE,
} from '../../lib/post-media'
import { parseFeedMusicUrl } from '../../lib/post-music'
import type { FeedMediaType, FeedMusic, FeedPerson } from '../../types/feed'

type PostComposerProps = {
  currentUser: FeedPerson
  onSubmit: (
    body: string,
    mediaFile: File | null,
    music: FeedMusic | null,
  ) => Promise<boolean>
  posting: boolean
}

function PostComposer({ currentUser, onSubmit, posting }: PostComposerProps) {
  const [draft, setDraft] = useState('')
  const [mediaFile, setMediaFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [musicUrlDraft, setMusicUrlDraft] = useState('')
  const [music, setMusic] = useState<FeedMusic | null>(null)
  const [musicError, setMusicError] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)

  useEffect(() => {
    if (!mediaFile) {
      setPreviewUrl(null)
      return
    }

    const objectUrl = URL.createObjectURL(mediaFile)
    setPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [mediaFile])

  useEffect(
    () => () => {
      const recorder = mediaRecorderRef.current
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null
        recorder.onstop = null
        recorder.stop()
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
    },
    [],
  )

  function openMediaPicker(type: FeedMediaType) {
    const input = fileInputRef.current
    if (!input) return

    input.accept = `${type}/*`
    input.click()
  }

  function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    const validationError = getPostMediaError(file)
    if (validationError) {
      setMediaError(validationError)
      return
    }

    setMediaError(null)
    setMediaFile(file)
  }

  async function startVoiceRecording() {
    setMediaError(null)
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setMediaError(
        'Trình duyệt này chưa hỗ trợ ghi âm. Hãy tải lên tệp âm thanh.',
      )
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStreamRef.current = stream
      const preferredMimeTypes = [
        'audio/webm;codecs=opus',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ]
      const mimeType = preferredMimeTypes.find((type) =>
        MediaRecorder.isTypeSupported(type),
      )
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream)
      const chunks: Blob[] = []

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        mediaStreamRef.current = null
        mediaRecorderRef.current = null
        setRecording(false)

        const recordedMimeType =
          recorder.mimeType.split(';', 1)[0] || 'audio/webm'
        const format = getPostMediaFormat(recordedMimeType)
        const audio = new Blob(chunks, { type: recordedMimeType })
        if (!format || audio.size === 0) {
          setMediaError('Chưa tạo được tệp ghi âm. Hãy thử lại.')
          return
        }

        const file = new File(
          [audio],
          `ghi-am-${Date.now()}.${format.extension}`,
          { type: recordedMimeType },
        )
        const validationError = getPostMediaError(file)
        if (validationError) {
          setMediaError(validationError)
          return
        }

        setMediaFile(file)
      }
      recorder.onerror = () => {
        stream.getTracks().forEach((track) => track.stop())
        mediaStreamRef.current = null
        mediaRecorderRef.current = null
        setRecording(false)
        setMediaError(
          'Không ghi âm được. Hãy kiểm tra quyền micro rồi thử lại.',
        )
      }

      mediaRecorderRef.current = recorder
      recorder.start()
      setMediaFile(null)
      setRecording(true)
    } catch (error) {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
      setMediaError(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Bạn chưa cấp quyền micro. Hãy cho phép truy cập micro để ghi âm.'
          : 'Không mở được micro. Hãy kiểm tra quyền truy cập rồi thử lại.',
      )
    }
  }

  function stopVoiceRecording() {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop()
    }
  }

  function removeAttachment() {
    setMediaFile(null)
    setMediaError(null)
  }

  function addMusic() {
    const selectedMusic = parseFeedMusicUrl(musicUrlDraft)
    if (!selectedMusic) {
      setMusicError(
        'Hãy dán link một bài hát công khai từ YouTube hoặc Spotify.',
      )
      return
    }

    setMusic(selectedMusic)
    setMusicUrlDraft('')
    setMusicError(null)
  }

  function removeMusic() {
    setMusic(null)
    setMusicError(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if ((!draft.trim() && !mediaFile && !music) || posting || recording) return

    const created = await onSubmit(draft.trim(), mediaFile, music)
    if (created) {
      setDraft('')
      setMediaFile(null)
      setMediaError(null)
      setMusic(null)
      setMusicUrlDraft('')
      setMusicError(null)
    }
  }

  const mediaType = mediaFile ? getPostMediaFormat(mediaFile.type)?.type : null

  return (
    <form
      className="feed-composer"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <div className="feed-composer-heading">
        <FeedAvatar person={currentUser} />
        <label htmlFor="feed-post-draft">Chia sẻ một điều với bạn bè</label>
      </div>
      <textarea
        id="feed-post-draft"
        maxLength={2000}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Bạn đang nghĩ gì hôm nay?"
        rows={3}
        value={draft}
      />

      <input
        accept="image/*,video/*,audio/*"
        aria-label="Chọn ảnh, video hoặc âm thanh"
        className="feed-media-file-input"
        onChange={handleFileSelection}
        ref={fileInputRef}
        type="file"
      />

      <div
        aria-label="Thêm nội dung đa phương tiện"
        className="feed-media-actions"
        role="group"
      >
        <button
          disabled={posting || recording}
          onClick={() => openMediaPicker('image')}
          type="button"
        >
          <span aria-hidden="true">▧</span> Ảnh
        </button>
        <button
          disabled={posting || recording}
          onClick={() => openMediaPicker('video')}
          type="button"
        >
          <span aria-hidden="true">▷</span> Video
        </button>
        <button
          disabled={posting || recording}
          onClick={() => openMediaPicker('audio')}
          type="button"
        >
          <span aria-hidden="true">♫</span> Âm thanh
        </button>
        <button
          className={recording ? 'is-recording' : ''}
          disabled={posting}
          onClick={() =>
            recording ? stopVoiceRecording() : void startVoiceRecording()
          }
          type="button"
        >
          <span aria-hidden="true">{recording ? '■' : '●'}</span>{' '}
          {recording ? 'Dừng ghi âm' : 'Ghi âm'}
        </button>
        {recording && (
          <span
            aria-live="polite"
            className="feed-recording-status"
            role="status"
          >
            Đang ghi âm…
          </span>
        )}
      </div>

      {mediaError && (
        <p className="feed-form-error" role="alert">
          {mediaError}
        </p>
      )}

      {mediaFile && previewUrl && mediaType && (
        <div className="feed-media-preview">
          <div className="feed-media-preview-content">
            {mediaType === 'image' ? (
              <img alt="Xem trước ảnh đính kèm" src={previewUrl} />
            ) : mediaType === 'video' ? (
              <video controls playsInline preload="metadata" src={previewUrl} />
            ) : (
              <audio controls preload="metadata" src={previewUrl} />
            )}
          </div>
          <div className="feed-media-preview-footer">
            <span>
              {mediaFile.name} ·{' '}
              {Math.max(1, Math.round(mediaFile.size / 1024))} KB
              {mediaFile.size > MAX_POST_MEDIA_SIZE ? ' · Quá dung lượng' : ''}
            </span>
            <button
              aria-label="Gỡ tệp đính kèm"
              onClick={removeAttachment}
              type="button"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className="feed-music-composer">
        <label htmlFor="feed-music-url">Thêm một bài nhạc</label>
        {music ? (
          <div className="feed-music-selected">
            <FeedMusicPlayer music={music} />
            <button
              aria-label="Gỡ bài nhạc"
              className="feed-music-remove"
              onClick={removeMusic}
              type="button"
            >
              Gỡ nhạc
            </button>
          </div>
        ) : (
          <>
            <div className="feed-music-input-row">
              <input
                autoComplete="off"
                id="feed-music-url"
                onChange={(event) => {
                  setMusicUrlDraft(event.target.value)
                  setMusicError(null)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addMusic()
                  }
                }}
                placeholder="Dán link YouTube hoặc Spotify"
                type="url"
                value={musicUrlDraft}
              />
              <button
                disabled={!musicUrlDraft.trim() || posting}
                onClick={addMusic}
                type="button"
              >
                Thêm
              </button>
            </div>
            <div className="feed-music-search-links">
              <a
                href="https://www.youtube.com/results?search_query=nh%E1%BA%A1c+Vi%E1%BB%87t+hot+m%E1%BB%9Bi+nh%E1%BA%A5t"
                rel="noreferrer"
                target="_blank"
              >
                Tìm nhạc Việt hot trên YouTube ↗
              </a>
              <a
                href="https://open.spotify.com/search/nh%E1%BA%A1c%20Vi%E1%BB%87t"
                rel="noreferrer"
                target="_blank"
              >
                Tìm trên Spotify ↗
              </a>
            </div>
            <p className="feed-music-help">
              Tìm một bài hát công khai, sao chép link của bài đó rồi dán vào
              đây. Chỉ hỗ trợ link bài hát đơn, không hỗ trợ playlist.
            </p>
            {musicError && (
              <p className="feed-form-error" role="alert">
                {musicError}
              </p>
            )}
          </>
        )}
      </div>

      <div className="feed-composer-footer">
        <span>{draft.length}/2000</span>
        <button
          className="feed-primary-button"
          disabled={
            (!draft.trim() && !mediaFile && !music) || posting || recording
          }
          type="submit"
        >
          {posting ? 'Đang đăng…' : 'Đăng bài'}
        </button>
      </div>
    </form>
  )
}

export default PostComposer
