import React, { useId } from 'react';

interface AppLogoProps {
  size?: number;
  className?: string;
}

/**
 * Custom geometric brand mark for Copilot Desktop:
 * Warm layered terracotta squircle with a sculpted folded-ribbon CLI chevron and cursor.
 */
export const AppLogo: React.FC<AppLogoProps> = ({ size = 28, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `cd-bg-${uid}`;
  const glowGradId = `cd-glow-${uid}`;
  const rimGradId = `cd-rim-${uid}`;
  const lowerArmGradId = `cd-low-${uid}`;
  const cursorGradId = `cd-cur-${uid}`;
  const shadowId = `cd-sh-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="Copilot Desktop"
    >
      <defs>
        <linearGradient id={bgGradId} x1="3" y1="1" x2="29" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E6835E" />
          <stop offset="52%" stopColor="#CE633E" />
          <stop offset="100%" stopColor="#B34A28" />
        </linearGradient>
        <radialGradient id={glowGradId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(9 6) rotate(48) scale(22)">
          <stop offset="0%" stopColor="#FFD2BA" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FFD2BA" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rimGradId} x1="16" y1="0" x2="16" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.32" />
          <stop offset="40%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#4A1608" stopOpacity="0.18" />
        </linearGradient>
        <linearGradient id={lowerArmGradId} x1="17.6" y1="16" x2="9.4" y2="21.8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE1D1" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#FFFDF9" stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id={cursorGradId} x1="16.8" y1="21.9" x2="24" y2="21.9" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFDF9" stopOpacity="0.98" />
          <stop offset="100%" stopColor="#FFE9DD" stopOpacity="0.86" />
        </linearGradient>
        <filter id={shadowId} x="4" y="5" width="24" height="23" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="1" stdDeviation="1" floodColor="#6E220C" floodOpacity="0.28" />
        </filter>
      </defs>

      {/* Squircle badge with warm top-left glow and subtle rim bevel */}
      <rect width="32" height="32" rx="8.5" fill={`url(#${bgGradId})`} />
      <rect width="32" height="32" rx="8.5" fill={`url(#${glowGradId})`} />
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="8"
        stroke={`url(#${rimGradId})`}
        strokeWidth="1"
      />

      {/* Sculpted folded-ribbon CLI prompt mark */}
      <g filter={`url(#${shadowId})`}>
        {/* Lower folded arm (subtle depth under the fold) */}
        <path
          d="M17.4 16L9.4 21.8"
          stroke={`url(#${lowerArmGradId})`}
          strokeWidth="3.3"
          strokeLinecap="round"
        />

        {/* Upper crisp wing arm */}
        <path
          d="M9.4 10.2L17.4 16"
          stroke="#FFFDF9"
          strokeWidth="3.3"
          strokeLinecap="round"
        />

        {/* Precision CLI cursor pill aligned to optical baseline */}
        <rect
          x="16.8"
          y="20.35"
          width="7.2"
          height="3.1"
          rx="1.55"
          fill={`url(#${cursorGradId})`}
        />
      </g>
    </svg>
  );
};
