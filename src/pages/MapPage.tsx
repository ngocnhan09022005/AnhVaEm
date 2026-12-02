import { Link } from 'react-router'

function MapPage() {
  return (
    <section className="mx-auto max-w-3xl py-12 sm:py-20">
      <Link className="text-sm font-medium text-[#8f5b52] hover:underline" to="/">
        ← Về trang chủ
      </Link>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight sm:text-5xl">
        Bản đồ của chúng mình
      </h1>
      <div className="mt-6 grid min-h-72 place-items-center rounded-3xl border border-[#e7dfda] bg-white/70 p-8 text-center shadow-sm">
        <div>
          <span aria-hidden="true" className="text-4xl">
            ♡
          </span>
          <p className="mt-3 text-sm leading-6 text-[#746b67]">
            Bản đồ và chia sẻ vị trí sẽ được kết nối ở bước phát triển tiếp theo.
          </p>
        </div>
      </div>
    </section>
  )
}

export default MapPage
