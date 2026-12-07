import React from 'react';

const ICON_RULES = [
  {
    label: 'Wait',
    keys: ['wait', 'hold', 'stay', 'pause', 'slow', 'forever'],
    render: (c) => (
      <>
        <path d="M7 3h10M7 21h10M8 3v4l4 4 4-4V3M8 21v-4l4-4 4 4v4" stroke={c} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  {
    label: 'Time',
    keys: ['minute', 'time', 'clock', 'hour', 'second', 'moment', 'late'],
    render: (c) => (
      <>
        <circle cx="12" cy="12" r="8.5" stroke={c} strokeWidth="1.8" fill="none" />
        <path d="M12 7.5V12l3 2" stroke={c} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  {
    label: 'Stars',
    keys: ['star', 'stars', 'spark', 'shine', 'neon', 'bright'],
    render: (c) => (
      <path d="M12 3l2.2 6.2L20.5 12l-6.3 2.8L12 21l-2.2-6.2L3.5 12l6.3-2.8L12 3z" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
    ),
  },
  {
    label: 'Night',
    keys: ['moon', 'midnight', 'night', 'dark', 'shadow', 'silver'],
    render: (c) => (
      <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
    ),
  },
  {
    label: 'Daylight',
    keys: ['sun', 'morning', 'day', 'light', 'lights', 'gold', 'warm'],
    render: (c) => (
      <>
        <circle cx="12" cy="12" r="4" stroke={c} strokeWidth="1.8" fill="none" />
        <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8" stroke={c} strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  {
    label: 'Fire',
    keys: ['fire', 'burn', 'burning', 'flame', 'hot', 'heat'],
    render: (c) => (
      <path d="M12 2.5c2.5 3.5 6 6.2 6 10.5a6 6 0 1 1-12 0c0-2.5 1.3-4.8 3-6.5 0 2 1.2 3 2.2 3 .8-2.2.8-4.5.8-7z" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
    ),
  },
  {
    label: 'Heart',
    keys: ['heart', 'heartbeat', 'love', 'feel', 'soul', 'kiss'],
    render: (c) => (
      <path d="M12 20s-7.5-4.7-7.5-10A4.5 4.5 0 0 1 12 6.8 4.5 4.5 0 0 1 19.5 10C19.5 15.3 12 20 12 20z" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
    ),
  },
  {
    label: 'Water',
    keys: ['rain', 'water', 'ocean', 'sea', 'tears', 'cry', 'falling', 'drop'],
    render: (c) => (
      <path d="M12 3.5C9 8 6.5 11 6.5 14a5.5 5.5 0 0 0 11 0c0-3-2.5-6-5.5-10.5z" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
    ),
  },
  {
    label: 'City',
    keys: ['city', 'street', 'town', 'home', 'house', 'building'],
    render: (c) => (
      <path d="M4 20V9l5-3v14M9 20V5l6-2v17M15 20v-9l5 2v7M2 20h20" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" strokeLinecap="round" />
    ),
  },
  {
    label: 'Road',
    keys: ['road', 'drive', 'walk', 'run', 'chasing', 'way', 'far', 'go'],
    render: (c) => (
      <>
        <path d="M6 20L9.5 4M18 20L14.5 4M12 7v2M12 12v2M12 17v2" stroke={c} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </>
    ),
  },
  {
    label: 'Music',
    keys: ['music', 'song', 'playing', 'sound', 'hear', 'echoes', 'voice', 'sing'],
    render: (c) => (
      <>
        <path d="M9 18V6l10-2v12" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
        <circle cx="6.5" cy="18" r="2.5" stroke={c} strokeWidth="1.8" fill="none" />
        <circle cx="16.5" cy="16" r="2.5" stroke={c} strokeWidth="1.8" fill="none" />
      </>
    ),
  },
  {
    label: 'Sky',
    keys: ['dream', 'dreams', 'sky', 'cloud', 'clouds', 'fly', 'wind', 'air'],
    render: (c) => (
      <path d="M7 18h10a4 4 0 0 0 .5-7.95A5.5 5.5 0 0 0 6.8 9.2 3.8 3.8 0 0 0 7 18z" stroke={c} strokeWidth="1.8" fill="none" strokeLinejoin="round" />
    ),
  },
  {
    label: 'Sight',
    keys: ['eye', 'eyes', 'see', 'look', 'watch', 'view'],
    render: (c) => (
      <>
        <path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z" stroke={c} strokeWidth="1.8" fill="none" />
        <circle cx="12" cy="12" r="2.5" stroke={c} strokeWidth="1.8" fill="none" />
      </>
    ),
  },
];

/** The topic a word belongs to (e.g. 'rain' → 'Water'), or null when no icon matches. */
export function wordIconLabel(word) {
  const clean = (word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return null;
  const match = ICON_RULES.find((rule) => rule.keys.includes(clean));
  return match ? match.label : null;
}

export function WordIcon({ word, color = 'currentColor', size = 24 }) {
  const clean = (word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return null;
  const match = ICON_RULES.find((rule) => rule.keys.includes(clean));
  if (!match) return null;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="word-inline-icon"
      aria-hidden="true"
    >
      {match.render(color)}
    </svg>
  );
}
