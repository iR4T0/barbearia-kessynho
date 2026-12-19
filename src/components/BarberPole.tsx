/**
 * Poste de barbeiro desenhado em SVG (luz vindo da esquerda).
 * Listras giram devagar; paradas quando o aparelho pede menos movimento.
 */
const reduceMotion =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function BarberPole({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 420" className={className} role="img" aria-label="Poste de barbeiro">
      <defs>
        <linearGradient id="chrome" x1="0" x2="1">
          <stop offset="0" stopColor="#f4f6fb" />
          <stop offset=".35" stopColor="#b9c2d3" />
          <stop offset=".7" stopColor="#6d7890" />
          <stop offset="1" stopColor="#9aa5bb" />
        </linearGradient>
        <linearGradient id="glass" x1="0" x2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity=".55" />
          <stop offset=".25" stopColor="#ffffff" stopOpacity=".08" />
          <stop offset=".8" stopColor="#0b1322" stopOpacity=".18" />
          <stop offset="1" stopColor="#0b1322" stopOpacity=".45" />
        </linearGradient>
        <pattern id="stripes" width="120" height="96" patternUnits="userSpaceOnUse" patternTransform="skewY(-28)">
          <rect width="120" height="96" fill="#fbfaf7" />
          <rect y="0" width="120" height="24" fill="#d62839" />
          <rect y="48" width="120" height="24" fill="#2f5bd3" />
          {reduceMotion ? null : <animateTransform
            attributeName="patternTransform"
            type="translate"
            from="0 0"
            to="0 96"
            dur="6s"
            repeatCount="indefinite"
            additive="sum"
          />}
        </pattern>
        <clipPath id="tube">
          <rect x="30" y="78" width="60" height="264" rx="6" />
        </clipPath>
      </defs>

      {/* sombra no chão */}
      <ellipse cx="66" cy="408" rx="46" ry="7" fill="#000" opacity=".35" />

      {/* topo */}
      <rect x="44" y="18" width="32" height="10" rx="5" fill="url(#chrome)" />
      <path d="M24 74 Q24 34 60 30 Q96 34 96 74 Z" fill="url(#chrome)" />
      <rect x="20" y="70" width="80" height="12" rx="6" fill="url(#chrome)" />

      {/* tubo de vidro com as listras */}
      <g clipPath="url(#tube)">
        <rect x="30" y="78" width="60" height="264" fill="url(#stripes)" />
        <rect x="30" y="78" width="60" height="264" fill="url(#glass)" />
        <rect x="38" y="84" width="6" height="252" rx="3" fill="#fff" opacity=".45" />
      </g>

      {/* base */}
      <rect x="20" y="338" width="80" height="12" rx="6" fill="url(#chrome)" />
      <path d="M26 350 L94 350 L86 386 Q60 396 34 386 Z" fill="url(#chrome)" />
      <rect x="40" y="386" width="40" height="14" rx="4" fill="#59647c" />
    </svg>
  );
}
