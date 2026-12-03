import React, { useId } from 'react';

interface BrandLogoProps {
  className?: string;
  variant?: 'square' | 'banner';
}

/**
 * Vector recreation faithful to the official Agua Cristalina emblem:
 * - Soft celeste water glow backdrop with subtle water droplets
 * - Bright cyan circle/dome (#0095D9) peeking between waves
 * - Three sweeping indigo-navy water wave ribbons
 * - Curved bold "Agua Cristalina" wrapping the dome arch
 * - Handwritten brush slogan "¡ Su Agua de Confianza !" included inside below the waves
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = '', variant = 'square' }) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `ac-bg-${uid}`;
  const waveGradId = `ac-wave-${uid}`;
  const domeClipId = `ac-dome-clip-${uid}`;
  const textArcId = `ac-text-arc-${uid}`;

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-[#DDF1FA] border border-[#7CCCEB] shadow-sm ${
        variant === 'banner' ? 'rounded-xl w-full' : 'rounded-xl'
      } ${className}`}
    >
      <svg
        viewBox="0 0 400 400"
        role="img"
        aria-label="Logo oficial de Agua Cristalina: ¡Su Agua de Confianza!"
        className="w-full h-full block select-none"
      >
        <defs>
          <radialGradient id={bgGradId} cx="50%" cy="44%" r="65%">
            <stop offset="0%" stopColor="#F2FBFF" />
            <stop offset="55%" stopColor="#D7EFFB" />
            <stop offset="100%" stopColor="#B5E0F6" />
          </radialGradient>

          <linearGradient id={waveGradId} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#442B69" />
            <stop offset="45%" stopColor="#262262" />
            <stop offset="100%" stopColor="#1B1F5A" />
          </linearGradient>

          {/* Clip bottom of cyan dome along the centerline of Wave 3 */}
          <clipPath id={domeClipId}>
            <path d="M 20,20 L 380,20 L 380,256 C 300,278 252,288 200,270 C 148,252 102,248 44,274 L 20,274 Z" />
          </clipPath>

          {/* Concentric arc tightly framing the cyan dome */}
          <path id={textArcId} d="M 87,186 A 113,113 0 1,1 313,186" />
        </defs>

        {/* Soft sky-celeste background */}
        <rect x="0" y="0" width="400" height="400" fill={`url(#${bgGradId})`} />

        {/* Subtle water bubbles echoing the official label */}
        <g fill="none" stroke="#4CAAD2" strokeWidth="1.8" opacity="0.45">
          <circle cx="46" cy="48" r="7" />
          <circle cx="66" cy="34" r="4" />
          <circle cx="348" cy="44" r="6" />
          <circle cx="364" cy="64" r="3.5" />
          <circle cx="34" cy="316" r="5" />
        </g>

        {/* Bright cyan dome */}
        <circle cx="200" cy="186" r="102" fill="#0D99D8" clipPath={`url(#${domeClipId})`} />

        {/* Three sweeping indigo-navy water waves */}
        <g fill="none" stroke={`url(#${waveGradId})`} strokeWidth="19" strokeLinecap="butt">
          <path d="M 44,214 C 102,188 148,192 200,210 C 252,228 300,218 356,196" />
          <path d="M 44,244 C 102,218 148,222 200,240 C 252,258 300,248 356,226" />
          <path d="M 44,274 C 102,248 148,252 200,270 C 252,288 300,278 356,256" />
        </g>

        {/* Bold curved brand name */}
        <text
          fill={`url(#${waveGradId})`}
          fontSize="41"
          fontWeight="800"
          fontFamily="'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, sans-serif"
          letterSpacing="0.4"
        >
          <textPath href={`#${textArcId}`} startOffset="50%" textAnchor="middle">
            Agua Cristalina
          </textPath>
        </text>

        {/* Slogan inside the logo below the waves */}
        <text
          x="200"
          y="346"
          textAnchor="middle"
          fill={`url(#${waveGradId})`}
          fontSize="37"
          fontWeight="700"
          fontFamily="'Caveat', 'Segoe Script', cursive"
        >
          ¡ Su Agua de Confianza !
        </text>
      </svg>
    </div>
  );
};
