type FeaturePlaceholderProps = {
  description: string
  eyebrow: string
  symbol: string
  title: string
}

function FeaturePlaceholder({
  description,
  eyebrow,
  symbol,
  title,
}: FeaturePlaceholderProps) {
  return (
    <section className="page-content">
      <p className="page-eyebrow">{eyebrow}</p>
      <h1 className="page-title">{title}</h1>
      <p className="page-description">{description}</p>
      <div className="placeholder-card">
        <span aria-hidden="true" className="placeholder-art">
          {symbol}
        </span>
        <h2 className="placeholder-title">Không gian của chúng mình</h2>
        <p className="placeholder-copy">
          Nội dung sẽ được bổ sung trong bước phát triển tiếp theo.
        </p>
      </div>
    </section>
  )
}

export default FeaturePlaceholder
