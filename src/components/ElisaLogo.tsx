import React from 'react';

interface ElisaLogoProps {
  size?: number;
  className?: string;
  label?: string;
}

export const ElisaLogo: React.FC<ElisaLogoProps> = ({
  size = 36,
  className = '',
  label = 'ELISA-VOICE Logo',
}) => {
  const uid = React.useId().replace(/:/g, '');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={label}
      className={`shrink-0 select-none ${className}`}
    >
      <defs>
        <linearGradient id={`elisa-ring-${uid}`} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="62%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#FACC15" />
        </linearGradient>
        <radialGradient id={`elisa-core-${uid}`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#1E293B" />
          <stop offset="100%" stopColor="#0B1120" />
        </radialGradient>
      </defs>

      {/* Outer Circular Base */}
      <circle cx="32" cy="32" r="30" fill={`url(#elisa-core-${uid})`} />

      {/* Outer Light Blue Ring */}
      <circle
        cx="32"
        cy="32"
        r="27"
        stroke={`url(#elisa-ring-${uid})`}
        strokeWidth="3.2"
      />

      {/* Precision Yellow Orbital Arc */}
      <path
        d="M32 5 A27 27 0 0 1 59 32"
        stroke="#FACC15"
        strokeWidth="3.6"
        strokeLinecap="round"
      />

      {/* Inner Subtle Orbit Ring */}
      <circle
        cx="32"
        cy="32"
        r="20.5"
        stroke="#38BDF8"
        strokeOpacity="0.24"
        strokeWidth="1"
      />

      {/* Stylized Geometric 'E' Monogram in Light Blue & Yellow */}
      <path
        d="M22 22.5H42"
        stroke="#38BDF8"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M22 32H36.5"
        stroke="#7DD3FC"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M22 41.5H42"
        stroke="#38BDF8"
        strokeWidth="4"
        strokeLinecap="round"
      />

      {/* Yellow Intelligence Node */}
      <circle cx="43" cy="32" r="3.4" fill="#FACC15" />
    </svg>
  );
};
