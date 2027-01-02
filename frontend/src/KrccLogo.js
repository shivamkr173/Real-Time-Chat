import React, { useState, useEffect } from 'react';
import { useBranding } from './branding';

export default function KrccLogo({ size = 36, className = '', alt, style }) {
  const { branding } = useBranding();
  const customLogo = branding?.logoUrl || '';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [customLogo]);

  const label = alt || branding?.shortName || 'KRCC';

  if (imgFailed && !customLogo) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        className={className}
        style={{ display: 'block', flexShrink: 0, ...style }}
        aria-label={label}
      >
        <defs>
          <linearGradient id="krcc-fallback-grad" x1="14" y1="12" x2="50" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={branding?.primaryColor || '#2dd4bf'} />
            <stop offset="100%" stopColor={branding?.accentColor || '#0e7490'} />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="15" fill="#141820" stroke="rgba(255,255,255,0.14)" strokeWidth="1.5" />
        <path
          d="M21 16h6v15l13-15h7L33.5 31.5 47 48h-7.5L27 33v15h-6V16z"
          fill="url(#krcc-fallback-grad)"
        />
        <circle cx="32.5" cy="15.5" r="2.6" fill="#34d399" />
      </svg>
    );
  }

  return (
    <img
      src={customLogo && !imgFailed ? customLogo : '/krcc-logo-192.png'}
      width={size}
      height={size}
      alt={label}
      className={className}
      draggable={false}
      onError={() => setImgFailed(true)}
      style={{
        width: size,
        height: size,
        display: 'block',
        flexShrink: 0,
        objectFit: 'cover',
        borderRadius: Math.round(size * 0.225),
        userSelect: 'none',
        ...style,
      }}
    />
  );
}
