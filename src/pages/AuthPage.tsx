import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import useAuth from '../hooks/useAuth'
import { getAuthErrorMessage } from '../lib/auth-errors'
import { SUPABASE_CONFIG_ERROR, supabase } from '../lib/supabase'

type AuthMode = 'login' | 'signup'
type RedirectState = { from?: { pathname?: string } }

type AuthPageProps = {
  mode: AuthMode
}

function AuthPage({ mode }: AuthPageProps) {
  const isSignUp = mode === 'signup'
  const { loading: checkingSession, user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [pending, setPending] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const requestedPath = (location.state as RedirectState | null)?.from?.pathname
  const redirectTo =
    requestedPath?.startsWith('/') && !requestedPath.startsWith('//')
      ? requestedPath
      : '/map'

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    setNotice(null)

    if (!supabase) {
      setErrorMessage(SUPABASE_CONFIG_ERROR)
      return
    }

    const normalizedEmail = email.trim()
    if (!normalizedEmail) {
      setErrorMessage('Vui lòng nhập email.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Vui lòng nhập địa chỉ email hợp lệ.')
      return
    }
    if (password.length < 6) {
      setErrorMessage('Mật khẩu cần có ít nhất 6 ký tự.')
      return
    }

    if (isSignUp && password !== passwordConfirmation) {
      setErrorMessage('Hai ô mật khẩu chưa khớp nhau.')
      return
    }

    setPending(true)
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { emailRedirectTo: window.location.origin },
        })

        if (error) throw error
        if (!data.session) {
          setNotice(
            'Tài khoản đã được tạo. Hãy mở email xác nhận, sau đó đăng nhập.',
          )
          return
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        })

        if (error) throw error
      }

      navigate(redirectTo, { replace: true })
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error))
    } finally {
      setPending(false)
    }
  }

  if (checkingSession) {
    return (
      <div aria-live="polite" className="session-loading" role="status">
        <span className="loading-indicator" />
        <span>Đang kiểm tra phiên đăng nhập…</span>
      </div>
    )
  }

  if (user) {
    return <Navigate replace to={redirectTo} />
  }

  return (
    <div className="auth-shell">
      <section aria-labelledby="auth-title" className="auth-card">
        <div className="auth-brand">
          <span aria-hidden="true" className="brand-mark">
            ♡
          </span>
          <span className="brand-name">Anh và Em</span>
        </div>

        <p className="page-eyebrow">Không gian của chúng mình</p>
        <h1 className="auth-title" id="auth-title">
          {isSignUp ? 'Tạo tài khoản' : 'Chào mừng trở lại'}
        </h1>
        <p className="auth-description">
          {isSignUp
            ? 'Đăng ký bằng email để bắt đầu kết nối.'
            : 'Đăng nhập để tiếp tục ở bên nhau.'}
        </p>

        {!supabase && (
          <p className="auth-message auth-message-error" role="alert">
            {SUPABASE_CONFIG_ERROR}
          </p>
        )}
        {errorMessage && (
          <p className="auth-message auth-message-error" role="alert">
            {errorMessage}
          </p>
        )}
        {notice && (
          <p className="auth-message auth-message-success" role="status">
            {notice}
          </p>
        )}

        <form
          className="auth-form"
          noValidate
          onSubmit={(event) => void handleSubmit(event)}
        >
          <label className="auth-field">
            <span>Email</span>
            <input
              autoComplete="email"
              autoCapitalize="none"
              className="auth-input"
              inputMode="email"
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ban@email.com"
              required
              type="email"
              value={email}
            />
          </label>

          <label className="auth-field">
            <span>Mật khẩu</span>
            <input
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              className="auth-input"
              minLength={6}
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Ít nhất 6 ký tự"
              required
              type="password"
              value={password}
            />
          </label>

          {isSignUp && (
            <label className="auth-field">
              <span>Nhập lại mật khẩu</span>
              <input
                autoComplete="new-password"
                className="auth-input"
                minLength={6}
                name="passwordConfirmation"
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                placeholder="Nhập lại mật khẩu"
                required
                type="password"
                value={passwordConfirmation}
              />
            </label>
          )}

          <button
            className="auth-submit"
            disabled={pending || !supabase}
            type="submit"
          >
            {pending
              ? isSignUp
                ? 'Đang tạo tài khoản…'
                : 'Đang đăng nhập…'
              : isSignUp
                ? 'Tạo tài khoản'
                : 'Đăng nhập'}
          </button>
        </form>

        <p className="auth-switch">
          {isSignUp ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}{' '}
          <Link to={isSignUp ? '/login' : '/signup'}>
            {isSignUp ? 'Đăng nhập' : 'Đăng ký'}
          </Link>
        </p>
      </section>
    </div>
  )
}

export default AuthPage
