import type { FeedPerson } from '../../types/feed'

type FeedAvatarProps = {
  className?: string
  person: FeedPerson
}

function FeedAvatar({ className = '', person }: FeedAvatarProps) {
  return (
    <span aria-hidden="true" className={`feed-avatar ${className}`}>
      {person.avatarUrl ? (
        <img alt="" src={person.avatarUrl} />
      ) : (
        person.displayName.trim().charAt(0).toLocaleUpperCase('vi-VN') || '♡'
      )}
    </span>
  )
}

export default FeedAvatar
