import { Link } from 'react-router'

function NotFoundPage() {
  return (
    <section className="page-content">
      <p className="page-eyebrow">404</p>
      <h1 className="page-title">Không tìm thấy trang này.</h1>
      <Link className="not-found-link" to="/map">
        Về bản đồ
      </Link>
    </section>
  )
}

export default NotFoundPage
