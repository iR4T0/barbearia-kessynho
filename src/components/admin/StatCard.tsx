export function StatCard({ label, value, testId }: { label: string; value: string | number; testId?: string }) {
  return (
    <div className="min-w-0 px-1 text-center">
      <p data-testid={testId} className="font-display text-2xl leading-none tabular-nums text-cream">
        {value}
      </p>
      <p className="mt-1 truncate text-[11px] font-medium text-cream/50">{label}</p>
    </div>
  );
}
