import React from 'react';

/*
 * Liner's own emoji set for the Flow word themes: flat sticker drawings with a thick ink outline
 * and a small shine, drawn on a 64×64 grid. They render identically on every machine, unlike
 * system emoji fonts.
 */

const INK = '#16161d';
const W = 3.6; // outline width

const line = { stroke: INK, strokeWidth: W, strokeLinejoin: 'round', strokeLinecap: 'round' };
const shine = { fill: '#ffffff', opacity: 0.85 };

const EMOJI = {
  fire: (
    <>
      <path d="M32 5c3 9 15 15 15 30a15 15 0 0 1-30 0c0-7 3-12 7-16 0 5 2 8 5 9 1-9-1-16 3-23z" fill="#ff6a2b" {...line} />
      <path d="M32 31c2 5 8 8 8 15a8 8 0 0 1-16 0c0-4 2-7 4-8 0 3 1 4 3 4 0-4 0-8 1-11z" fill="#ffd23f" />
      <ellipse cx="24" cy="30" rx="2.2" ry="4.5" transform="rotate(20 24 30)" {...shine} />
    </>
  ),
  water: (
    <>
      <path d="M32 6C26 17 15 27 15 39a17 17 0 0 0 34 0C49 27 38 17 32 6z" fill="#3aa8ff" {...line} />
      <path d="M32 46a9 9 0 0 1-9-8" fill="none" stroke="#bfe6ff" strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="25" cy="32" rx="3" ry="5.5" transform="rotate(25 25 32)" {...shine} />
    </>
  ),
  stars: (
    <>
      <path d="M32 6l7.6 16 17.4 2.3-12.8 12 3.3 17.3L32 45.3 16.5 53.6l3.3-17.3L7 24.3l17.4-2.3z" fill="#ffd23f" {...line} />
      <path d="M32 18l3.6 7.6 8.3 1.1" fill="none" stroke="#fff3b0" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  love: (
    <>
      <path d="M32 55S8 41 8 24a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 17-24 31-24 31z" fill="#ff3d7f" {...line} />
      <ellipse cx="19" cy="22" rx="3.4" ry="5.5" transform="rotate(-35 19 22)" {...shine} />
    </>
  ),
  electric: (
    <>
      <path d="M37 4L13 36h15l-5 24 26-34H33z" fill="#ffe14a" {...line} />
      <path d="M33 13l-9 13" fill="none" stroke="#fffbd6" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  ice: (
    <>
      <rect x="10" y="12" width="44" height="42" rx="9" fill="#a9e4ff" {...line} />
      <path d="M10 26l14-14M44 54l10-10" fill="none" stroke="#e6f8ff" strokeWidth="3" strokeLinecap="round" />
      <rect x="17" y="19" width="10" height="6" rx="3" transform="rotate(-45 22 22)" {...shine} />
    </>
  ),
  gold: (
    <>
      <circle cx="32" cy="32" r="24" fill="#ffc83d" {...line} />
      <circle cx="32" cy="32" r="16" fill="#ffd96b" stroke="#c98b12" strokeWidth="2.6" />
      <path d="M32 22l3 6.2 6.8.9-5 4.7 1.3 6.7L32 37.3l-6.1 3.2 1.3-6.7-5-4.7 6.8-.9z" fill="#e0a21a" />
      <ellipse cx="20" cy="20" rx="3" ry="5" transform="rotate(-40 20 20)" {...shine} />
    </>
  ),
  night: (
    <>
      <path d="M44 8a24 24 0 1 0 14 32A19 19 0 0 1 44 8z" fill="#ffe59a" {...line} />
      <circle cx="26" cy="34" r="3" fill="#f2c55c" />
      <circle cx="33" cy="46" r="2.2" fill="#f2c55c" />
      <path d="M52 12l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5z" fill="#ffffff" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
    </>
  ),
  sun: (
    <>
      <g {...line} fill="none" strokeWidth="4">
        <path d="M32 3v8M32 53v8M3 32h8M53 32h8M11.5 11.5l5.6 5.6M46.9 46.9l5.6 5.6M52.5 11.5l-5.6 5.6M17.1 46.9l-5.6 5.6" />
      </g>
      <circle cx="32" cy="32" r="15" fill="#ffc531" {...line} />
      <ellipse cx="26" cy="26" rx="3" ry="4.6" transform="rotate(-40 26 26)" {...shine} />
    </>
  ),
  sky: (
    <>
      <path d="M18 50h30a11 11 0 0 0 1-22 15 15 0 0 0-28-4 12 12 0 0 0-3 26z" fill="#ffffff" {...line} />
      <path d="M20 44h24" fill="none" stroke="#cfe0ff" strokeWidth="3.2" strokeLinecap="round" />
    </>
  ),
  music: (
    <>
      <path d="M24 46V14l28-6v30" fill="none" {...line} strokeWidth="5" />
      <path d="M24 14l28-6v8l-28 6z" fill="#b98bff" {...line} />
      <ellipse cx="17" cy="47" rx="8" ry="6.5" fill="#b98bff" {...line} />
      <ellipse cx="45" cy="39" rx="8" ry="6.5" fill="#b98bff" {...line} />
      <ellipse cx="14.5" cy="45" rx="2" ry="1.4" {...shine} />
    </>
  ),
  speed: (
    <>
      <path d="M22 18h22a8 8 0 1 1-8 8" fill="none" {...line} strokeWidth="5" stroke="#6ee7ff" />
      <path d="M22 18h22a8 8 0 1 1-8 8" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8 32h40a9 9 0 1 1-9 9" fill="none" {...line} strokeWidth="5" stroke="#ffffff" />
      <path d="M8 32h40a9 9 0 1 1-9 9" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M14 46h18" fill="none" stroke="#6ee7ff" strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  boom: (
    <>
      <path d="M32 4l6 13 13-7-3 14 13 4-12 7 9 11-14-1-1 14-11-9-11 9-1-14-14 1 9-11L3 32l13-4-3-14 13 7z" fill="#ff4b2b" {...line} />
      <path d="M32 18l4 8 8-3-2 8 7 3-7 4 4 6-8 0-1 8-5-5-6 5-1-8h-8l4-6-7-4 7-3-2-8 8 3z" fill="#ffd25e" />
    </>
  ),
};

export const FLOW_EMOJI_IDS = Object.keys(EMOJI);

export function FlowEmoji({ themeId, size = 32, style, className }) {
  const art = EMOJI[themeId];
  if (!art) return null;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} style={style} aria-hidden="true">
      {art}
    </svg>
  );
}

/*
 * What a theme shows, per the Emoji setting: undefined or 'bkc' (kept for saved settings) = our drawing, 'off' = nothing,
 * anything else = that emoji character (system emoji font).
 */
export function flowEmojiOff(choice) {
  return choice === 'off';
}

export function FlowThemeEmoji({ themeId, choice, size = 32, fill = false }) {
  if (choice === 'off') return null;
  if (choice && choice !== 'bkc') {
    return (
      <span className="flow-emoji-char" style={fill ? undefined : { fontSize: `${size * 0.82}px` }}>
        {choice}
      </span>
    );
  }
  return <FlowEmoji themeId={themeId} size={size} style={fill ? { width: '100%', height: '100%' } : undefined} />;
}
