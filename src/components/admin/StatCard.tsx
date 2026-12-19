export function StatCard({ label, value, highlight = false, testId }: { label: string; value: string | number; highlight?: boolean; testId?: string }) {
  return (
    <div className={`rounded-xl border px-3 py-3 text-center ${highlight ? 'border-gold-500/50 bg-gold-500/10' : 'border-white/8 bg-graphite-800'}`}>
      <p data-testid={testId} className={`font-display text-3xl font-semibold leading-none ${highlight ? 'text-gold-300' : 'text-cream'}`}>
        {value}
      </p>
      <p className="mt-1.5 text-[11px] font-medium uppercase tracking-wider text-cream/55">{label}</p>
    </div>
  );
}
