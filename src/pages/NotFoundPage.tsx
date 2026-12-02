import { Link } from 'react-router'

function NotFoundPage() {
  return (
    <section className="mx-auto grid min-h-[65svh] max-w-3xl content-center justify-items-start py-12">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#9a7065]">
        404
      </p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">
        Không tìm thấy trang này.
      </h1>
      <Link
        className="mt-6 rounded-full bg-[#a45f55] px-5 py-3 text-sm font-semibold text-white hover:bg-[#8f4e46]"
        to="/"
      >
        Về trang chủ
      </Link>
    </section>
  )
}

export default NotFoundPage
