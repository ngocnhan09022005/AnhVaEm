import { NavLink } from 'react-router'

const tabs = [
  {
    to: '/home',
    label: 'Trang chủ',
    path: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10Z',
  },
  {
    to: '/chat',
    label: 'Chat',
    path: 'M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z',
  },
  {
    to: '/tasks',
    label: 'Nhiệm vụ',
    path: 'm9 11 2 2 4-4m5 3a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  },
  {
    to: '/profile',
    label: 'Cá nhân',
    path: 'M20 21a8 8 0 0 0-16 0m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  },
] as const

function BottomTabBar() {
  return (
    <nav aria-label="Điều hướng chính" className="bottom-tab-bar">
      {tabs.map((tab) => (
        <NavLink
          aria-label={tab.label}
          className="tab-link"
          end={tab.to !== '/profile'}
          key={tab.to}
          to={tab.to}
        >
          <svg aria-hidden="true" className="tab-icon" viewBox="0 0 24 24">
            <path d={tab.path} />
          </svg>
          <span>{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export default BottomTabBar
