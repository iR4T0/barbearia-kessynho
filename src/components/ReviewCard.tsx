/** "Curtiu o corte?": leva o cliente para avaliar a barbearia no Google. */
export function ReviewCard({ url, onClose }: { url: string; onClose?: () => void }) {
  return (
    <section className="relative rounded-2xl bg-graphite-700 px-5 py-5 text-center" data-testid="google-review">
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar avaliação"
          className="absolute right-2 top-2 grid size-10 place-items-center rounded-full text-cream/50 hover:text-cream"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      ) : null}
      <p className="flex justify-center gap-1 text-gold-400" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <svg key={i} viewBox="0 0 24 24" className="size-6" fill="currentColor">
            <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5-4.9-4.6 6.6-.8z" />
          </svg>
        ))}
      </p>
      <p className="mt-2 font-display text-xl text-cream">Curtiu o corte?</p>
      <p className="mt-1 text-[15px] text-cream/70">Deixe sua avaliação no Google. Leva 10 segundos e ajuda muito a barbearia.</p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-gold-500 px-4 font-semibold text-white hover:bg-gold-600"
      >
        Avaliar no Google
      </a>
    </section>
  );
}
