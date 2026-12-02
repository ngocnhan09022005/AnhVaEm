import { Link } from 'react-router'

function HomePage() {
  return (
    <section className="mx-auto flex min-h-[75svh] max-w-3xl flex-col justify-center py-14 sm:py-20">
      <p className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-[#9a7065]">
        Gần nhau, dù ở bất cứ đâu
      </p>
      <h1 className="max-w-2xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
        Một góc nhỏ dành cho những người thương nhau.
      </h1>
      <p className="mt-5 max-w-xl text-base leading-7 text-[#746b67] sm:text-lg">
        Chia sẻ khoảnh khắc, nhắn tin và luôn biết người quan trọng với bạn đang ở đâu.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#a45f55] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#8f4e46] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a45f55]"
          to="/map"
        >
          Khám phá bản đồ
        </Link>
        <span className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#e7dfda] bg-white/70 px-6 py-3 text-sm font-medium text-[#746b67]">
          Không gian của bạn đang sẵn sàng
        </span>
      </div>
    </section>
  )
}

export default HomePage
