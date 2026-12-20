export function StatCard({ label, value, highlight = false, testId }: { label: string; value: string | number; highlight?: boolean; testId?: string }) {
  return (
    <div className={`rounded-2xl px-4 py-3.5 ${highlight ? 'bg-gold-500 text-white' : 'bg-graphite-800/70'}`}>
      <p data-testid={testId} className={`font-display text-3xl leading-none tabular-nums ${highlight ? 'text-white' : 'text-cream'}`}>
        {value}
      </p>
      <p className={`mt-1.5 text-xs font-medium ${highlight ? 'text-white/80' : 'text-cream/55'}`}>{label}</p>
    </div>
  );
}
