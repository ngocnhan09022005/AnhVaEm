import { Navigate, Route, Routes } from 'react-router'
import AppLayout from './components/AppLayout'
import ProtectedRoute from './components/ProtectedRoute'
import AuthPage from './pages/AuthPage'
import ChatPage from './pages/ChatPage'
import ChatThreadPage from './pages/ChatThreadPage'
import ConnectionsPage from './pages/ConnectionsPage'
import AdminPage from './pages/AdminPage'
import HomePage from './pages/HomePage'
import MapPage from './pages/MapPage'
import NotFoundPage from './pages/NotFoundPage'
import PersonProfilePage from './pages/PersonProfilePage'
import ProfilePage from './pages/ProfilePage'
import TasksPage from './pages/TasksPage'

function App() {
  return (
    <Routes>
      <Route element={<AuthPage mode="login" />} path="/login" />
      <Route element={<AuthPage mode="signup" />} path="/signup" />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route element={<Navigate replace to="/home" />} index />
          <Route element={<HomePage />} path="home" />
          <Route element={<AdminPage />} path="admin" />
          <Route element={<MapPage />} path="map" />
          <Route element={<ChatPage />} path="chat" />
          <Route element={<ChatThreadPage />} path="chat/:recipientId" />
          <Route element={<TasksPage />} path="tasks" />
          <Route element={<ProfilePage />} path="profile" />
          <Route element={<ConnectionsPage />} path="profile/connections" />
          <Route element={<PersonProfilePage />} path="people/:personId" />
        </Route>
      </Route>
      <Route element={<NotFoundPage />} path="*" />
    </Routes>
  )
}

export default App
