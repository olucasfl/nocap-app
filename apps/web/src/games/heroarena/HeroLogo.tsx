import { useId } from 'react';

/**
 * Logo animada da Arena de Heróis: emblema hexagonal com raio e texto chanfrado em metal. O brilho que passa é um
 * retângulo que só translada (transform), e some com `prefers-reduced-motion`.
 */
export function HeroLogo({ compact = false }: { compact?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`hx-logosvg${compact ? ' compact' : ''}`} viewBox="0 0 640 150" role="img" aria-label="Arena de Heróis">
      <defs>
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff6d6" />
          <stop offset="0.45" stopColor="#ffc21a" />
          <stop offset="0.5" stopColor="#b9790a" />
          <stop offset="1" stopColor="#ffe08a" />
        </linearGradient>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bfeaff" />
          <stop offset="0.5" stopColor="#2fc4ff" />
          <stop offset="1" stopColor="#0b4a78" />
        </linearGradient>
        <clipPath id={`t${id}`}>
          <text x="165" y="70" className="hx-lg-a">ARENA DE</text>
          <text x="165" y="136" className="hx-lg-b">HERÓIS</text>
        </clipPath>
        <filter id={`g${id}`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <g filter={`url(#g${id})`}>
        <polygon points="80,8 142,42 142,108 80,142 18,108 18,42" fill="#0d1424" stroke={`url(#m${id})`} strokeWidth="6" />
        <polygon points="80,26 126,52 126,98 80,124 34,98 34,52" fill="none" stroke={`url(#b${id})`} strokeWidth="2.5" />
        <path d="M88 34 58 82h22l-8 34 38-52H88z" fill={`url(#m${id})`} stroke="#3a2400" strokeWidth="2" strokeLinejoin="round" />
      </g>
      <g strokeLinejoin="round">
        <text x="165" y="70" className="hx-lg-a" fill="#05080f" stroke="#05080f" strokeWidth="9">ARENA DE</text>
        <text x="165" y="136" className="hx-lg-b" fill="#05080f" stroke="#05080f" strokeWidth="11">HERÓIS</text>
        <text x="165" y="70" className="hx-lg-a" fill={`url(#b${id})`} stroke="#0b2a44" strokeWidth="1.5">ARENA DE</text>
        <text x="165" y="136" className="hx-lg-b" fill={`url(#m${id})`} stroke="#3a2400" strokeWidth="2">HERÓIS</text>
      </g>
      <g clipPath={`url(#t${id})`}>
        <rect className="hx-shine" x="-120" y="0" width="70" height="150" fill="#fff" opacity="0.55" transform="skewX(-20)" />
      </g>
    </svg>
  );
}
