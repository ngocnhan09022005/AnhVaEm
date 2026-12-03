import { useContext } from 'react'
import { AuthContext } from '../components/AuthProvider'

function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth cần được dùng bên trong AuthProvider.')
  }

  return context
}

export default useAuth
