import React, { useMemo } from 'react';

const BULB_COLORS = [
  { fill: '#ef4444', glow: 'rgba(239, 68, 68, 0.55)' },   // Festive Red
  { fill: '#38bdf8', glow: 'rgba(56, 189, 248, 0.55)' },  // Ice Blue
  { fill: '#10b981', glow: 'rgba(16, 185, 129, 0.55)' },  // Pine Green
  { fill: '#f59e0b', glow: 'rgba(245, 158, 11, 0.55)' },  // Warm Gold
  { fill: '#f43f5e', glow: 'rgba(244, 63, 94, 0.55)' },   // Berry Rose
];

/**
 * Lightweight GPU-accelerated falling snowflakes across the viewport.
 * Strictly pointer-events-none so it never interferes with clicks or typing.
 */
export function SnowfallOverlay({ count = 34 }) {
  const flakes = useMemo(() => {
    return Array.from({ length: count }).map((_, i) => {
      const seed = (i * 37 + 13) % 100;
      return {
        id: i,
        left: `${(i * (100 / count) + (seed % 7)) % 100}%`,
        size: 6 + (seed % 10),
        duration: 9 + (seed % 12),
        delay: -((seed * 0.37) % 14),
        opacity: 0.35 + ((seed % 5) * 0.11),
        drift: (i % 2 === 0 ? 1 : -1) * (14 + (seed % 26)),
        isStar: i % 3 === 0,
      };
    });
  }, [count]);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden z-40 select-none"
    >
      {flakes.map((f) => (
        <span
          key={f.id}
          className="winter-snowflake absolute -top-6 text-sky-300 dark:text-sky-100"
          style={{
            left: f.left,
            fontSize: `${f.size}px`,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            '--snow-drift': `${f.drift}px`,
          }}
        >
          {f.isStar ? '❄' : '•'}
        </span>
      ))}
    </div>
  );
}

/**
 * Hanging multicolored twinkling Christmas fairy lights draped along the bottom edge of the topbar.
 */
export function ChristmasLightsBar() {
  const bulbs = useMemo(() => Array.from({ length: 34 }), []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative w-full h-4 overflow-hidden select-none -mt-[1px]"
    >
      {/* Subtle scalloped wire SVG */}
      <svg
        viewBox="0 0 1200 18"
        preserveAspectRatio="none"
        className="w-full h-3 text-slate-300/80 dark:text-slate-600/80"
      >
        <path
          d="M0,1 Q30,12 60,2 T120,2 T180,2 T240,2 T300,2 T360,2 T420,2 T480,2 T540,2 T600,2 T660,2 T720,2 T780,2 T840,2 T900,2 T960,2 T1020,2 T1080,2 T1140,2 T1200,2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>

      {/* Multicolored glowing bulbs */}
      <div className="absolute inset-x-0 top-0.5 flex items-center justify-around px-2">
        {bulbs.map((_, i) => {
          const c = BULB_COLORS[i % BULB_COLORS.length];
          return (
            <span
              key={i}
              className="christmas-bulb inline-block w-2 h-2.5 rounded-full"
              style={{
                backgroundColor: c.fill,
                boxShadow: `0 0 8px 2px ${c.glow}`,
                animationDelay: `${(i % 6) * 0.35}s`,
                transform: `translateY(${i % 2 === 0 ? 2 : 5}px)`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Crisp snow-drift frosting draped across the top edge of the deep midnight navy sidebar.
 */
export function SidebarSnowCap() {
  return (
    <div aria-hidden="true" className="w-full overflow-hidden pointer-events-none select-none">
      <svg
        viewBox="0 0 260 16"
        preserveAspectRatio="none"
        className="w-full h-3.5 block"
      >
        <path
          d="M0,0 L260,0 L260,7 C242,14 226,4 205,10 C186,15 170,5 148,11 C128,16 112,5 92,10 C70,15 52,5 32,11 C18,15 8,9 0,11 Z"
          fill="#f8fbff"
          opacity="0.96"
        />
      </svg>
    </div>
  );
}

/**
 * SGH Logo badge topped with a festive Santa Hat (matching the reference sidebar branding).
 */
export function SantaHatLogo({ showHat = true, size = 'md' }) {
  const boxCls =
    size === 'lg'
      ? 'w-12 h-12 rounded-2xl text-lg'
      : 'w-9 h-9 rounded-xl text-xs';

  return (
    <div className="relative inline-flex shrink-0">
      {showHat && (
        <svg
          viewBox="0 0 40 28"
          className="w-7 h-5 absolute -top-2.5 -left-2 -rotate-12 drop-shadow pointer-events-none z-10"
          aria-hidden="true"
        >
          {/* Red hat body */}
          <path d="M5,20 C10,4 26,2 34,11 C27,11 23,14 22,20 Z" fill="#dc2626" />
          {/* White fur trim */}
          <rect x="3" y="18" width="22" height="5.5" rx="2.75" fill="#ffffff" />
          {/* White pom-pom */}
          <circle cx="34.5" cy="11.5" r="3.5" fill="#ffffff" />
        </svg>
      )}
      <div
        className={`${boxCls} bg-gradient-to-br from-amber-400 via-amber-500 to-orange-500 flex items-center justify-center text-[#0f2342] font-black tracking-tight shadow-md`}
      >
        SGH
      </div>
    </div>
  );
}
