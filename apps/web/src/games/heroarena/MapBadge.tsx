import type { ReactElement } from 'react';
import { haMap } from '@nocap/games/heroarena';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** Miniatura desenhada do mapa (silhueta e cores do tema), para o seletor de modos e o lobby. */
export function MapBadge({ mapId, label = true }: { mapId: string; label?: boolean }) {
  if (!mapId) return null;
  const m = haMap(mapId);
  const t = m.theme;
  const a = hex(t.accent), b = hex(t.accent2);
  const dark = mapId === 'danger' ? '#9aa3b4' : '#05060d';
  let art: ReactElement;
  if (mapId === 'bifrost') {
    art = (<>
      <rect y="0" width="160" height="60" fill="url(#sky)" />
      <path d="M0 62 L160 62 L160 90 L0 90Z" fill="#c9a257" /><path d="M0 62 L160 62" stroke="#fff3c4" strokeWidth="1.5" />
      {[28, 62, 98, 132].map((x) => <rect key={x} x={x} y="34" width="6" height="28" fill="#6b5a8a" stroke={b} strokeWidth="1" />)}
      <path d="M20 20 L80 60 L140 20" stroke="#ffc84a" strokeWidth="2" fill="none" opacity="0.6" />
    </>);
  } else if (mapId === 'torre') {
    art = (<>
      <rect width="160" height="90" fill="url(#sky)" />
      {[8, 30, 112, 134].map((x, i) => <rect key={x} x={x} y={14 + i * 5} width="20" height="70" fill="#0b1320" stroke={b} strokeWidth="0.8" />)}
      <ellipse cx="80" cy="74" rx="46" ry="9" fill="#0e1828" stroke={a} strokeWidth="2" />
      <ellipse cx="80" cy="74" rx="22" ry="4" fill={a} opacity="0.5" />
    </>);
  } else if (mapId === 'cruzamento') {
    art = (<>
      <rect width="160" height="90" fill="url(#sky)" />
      {[6, 40, 106, 130].map((x, i) => <g key={x}><rect x={x} y={12 + i * 6} width="26" height="78" fill="#0a0c18" />{[0, 1, 2, 3, 4, 5].map((r) => <rect key={r} x={x + 4} y={20 + i * 6 + r * 9} width="18" height="3" fill={r % 2 ? '#ffcf8a' : '#8fe6ff'} opacity="0.85" />)}</g>)}
      <rect y="70" width="160" height="20" fill="#1b1c22" /><path d="M0 80 H160" stroke="#e6c846" strokeDasharray="8 6" />
      <rect x="62" y="50" width="36" height="5" fill={a} />
    </>);
  } else if (mapId === 'reator') {
    art = (<>
      <rect width="160" height="90" fill="url(#sky)" />
      <rect y="68" width="160" height="22" fill="#2a1a12" />
      {[0, 1, 2].map((i) => <ellipse key={i} cx="80" cy="40" rx={26 + i * 8} ry={8 + i * 3} fill="none" stroke="#dfe6ee" strokeWidth="2.5" transform={`rotate(${i * 30 - 30} 80 40)`} />)}
      <circle cx="80" cy="40" r="13" fill={a} /><circle cx="80" cy="40" r="22" fill={a} opacity="0.25" />
    </>);
  } else {
    art = (<>
      <rect width="160" height="90" fill="url(#sky)" />
      {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${i * 20} 90 L${60 + i * 5} 50`} stroke={a} strokeWidth="0.8" opacity="0.7" />)}
      {[50, 58, 68, 80].map((y) => <path key={y} d={`M0 ${y} H160`} stroke={a} strokeWidth="0.8" opacity="0.7" />)}
      {[0, 1, 2].map((i) => <rect key={i} x={40 + i * 34} y={38} width="18" height="18" fill={dark} />)}
    </>);
  }
  return (
    <figure className="hx-mapbadge" aria-label={`Mapa: ${m.name}`}>
      <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={mapId === 'danger' ? '#dfe4ee' : hex(t.sky)} />
            <stop offset="1" stopColor={mapId === 'danger' ? '#b8c0d0' : hex(t.fog)} />
          </linearGradient>
        </defs>
        {art}
      </svg>
      {label && <figcaption>{m.name}</figcaption>}
    </figure>
  );
}
