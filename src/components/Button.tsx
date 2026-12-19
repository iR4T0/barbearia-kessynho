import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'gold' | 'outline' | 'danger' | 'ghost' | 'dark';
type Size = 'sm' | 'md' | 'lg';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  full?: boolean;
  children: ReactNode;
}

const VARIANT: Record<Variant, string> = {
  gold:
    'bg-linear-to-b from-gold-300 to-gold-500 text-ink shadow-[0_8px_24px_-10px_rgba(201,162,75,0.7)] hover:from-gold-200 hover:to-gold-400',
  outline: 'border border-gold-500/60 text-gold-300 hover:bg-gold-500/10',
  danger: 'border border-danger/60 text-danger hover:bg-danger/10',
  ghost: 'text-cream/80 hover:bg-white/5',
  dark: 'bg-graphite-700 text-cream hover:bg-graphite-600 border border-white/5',
};

const SIZE: Record<Size, string> = {
  sm: 'min-h-10 px-3 text-sm',
  md: 'min-h-12 px-5 text-base',
  lg: 'min-h-14 px-6 text-lg',
};

export function Button({ variant = 'gold', size = 'md', loading = false, full = false, className = '', disabled, children, type = 'button', ...rest }: Props) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[
        'inline-flex select-none items-center justify-center gap-2 rounded-xl font-display font-semibold uppercase tracking-wider transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300',
        'disabled:cursor-not-allowed disabled:opacity-40 active:translate-y-px',
        VARIANT[variant],
        SIZE[size],
        full ? 'w-full' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Carregando"
      className={`inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}
