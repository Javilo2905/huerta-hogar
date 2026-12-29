'use client';

import { useState } from 'react';

export default function HuertaHogarLogo({ variant = 'light', compact = false }) {
  const [imgError, setImgError] = useState(false);
  const isLight = variant === 'light';
  const subTextClass = isLight ? 'text-slate-300' : 'text-[#475569]';
  const titleClass = isLight ? 'text-white' : 'text-[#0B1F3A]';

  return (
    <div className="inline-flex items-center gap-2 sm:gap-2.5 min-w-0 max-w-full select-none">
      {!imgError ? (
        <div
          className={`rounded-xl bg-white p-1 border border-[#E2E8F0] shadow-sm overflow-hidden shrink-0 flex items-center justify-center ${
            compact ? 'w-9 h-9 sm:w-10 sm:h-10' : 'w-9 h-9 sm:w-11 sm:h-11'
          }`}
        >
          <img
            src="/assets/logos/huerta-hogar-logo.jpg"
            alt="Logo Huerta Hogar"
            onError={() => setImgError(true)}
            className="w-full h-full object-contain"
          />
        </div>
      ) : (
        <svg
          width={compact ? 36 : 42}
          height={compact ? 36 : 42}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Logo Huerta Hogar"
          className="shrink-0"
        >
          <path d="M8 28L32 9L56 28" stroke="#FF6B00" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="25" y="21" width="5.5" height="5.5" rx="1" fill={isLight ? '#FFFFFF' : '#0B1F3A'} />
          <rect x="33.5" y="21" width="5.5" height="5.5" rx="1" fill={isLight ? '#FFFFFF' : '#0B1F3A'} />
          <rect x="25" y="29" width="5.5" height="5.5" rx="1" fill={isLight ? '#FFFFFF' : '#0B1F3A'} />
          <rect x="33.5" y="29" width="5.5" height="5.5" rx="1" fill={isLight ? '#FFFFFF' : '#0B1F3A'} />
          <path
            d="M12 36H19L23.5 49H46.5L51 39H23"
            stroke={isLight ? '#FFFFFF' : '#0B1F3A'}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="26.5" cy="55.5" r="3.2" fill="#FF6B00" />
          <circle cx="43.5" cy="55.5" r="3.2" fill="#FF6B00" />
        </svg>
      )}

      <div className="leading-tight min-w-0">
        <span
          className={`font-display font-extrabold tracking-tight block truncate ${
            compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
          } ${titleClass}`}
        >
          Huerta <span className="text-[#FF6B00]">Hogar</span>
        </span>
        {!compact && (
          <span className={`hidden sm:block text-[11px] font-medium truncate ${subTextClass}`}>
            Electrodomésticos · Argentina
          </span>
        )}
      </div>
    </div>
  );
}
