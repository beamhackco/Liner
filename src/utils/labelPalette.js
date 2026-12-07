/**
 * "Record label" palette: the whole window is printed in two colours — a field dyed
 * from the album cover's highlight, and a light ink. Every song re-dyes the field.
 *
 * The dye strength is chosen per colour so body ink always clears 7:1 and secondary
 * ink 4.5:1 on the field, whatever the cover looks like.
 */
const BASE = [10, 11, 18]; // the dark the dye is mixed into
const WHITE = [255, 255, 255];

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [56, 189, 248];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
const toHex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

function luminance([r, g, b]) {
  const f = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function labelPalette(highlightHex) {
  const hi = hexToRgb(highlightHex);

  // Strongest dye that still lets near-white ink read at 7:1.
  let field = mix(hi, BASE, 0.55);
  let ink = mix(field, WHITE, 0.06);
  for (let t = 0.55; t >= 0.15 && contrast(ink, field) < 7; t -= 0.05) {
    field = mix(hi, BASE, t);
    ink = mix(field, WHITE, 0.06);
  }

  let k = 0.7;
  let ink2 = mix(ink, field, k);
  while (contrast(ink2, field) < 4.6 && k < 0.96) {
    k += 0.04;
    ink2 = mix(ink, field, k);
  }

  return {
    '--field': toHex(field),
    '--field-deep': toHex(mix(field, BASE, 0.62)),
    '--inset': toHex(mix(field, [5, 5, 8], 0.16)),
    '--ink': toHex(ink),
    '--ink-2': toHex(ink2),
    '--rule': toHex(mix(ink, field, 0.2)),
    '--on-ink': toHex(field),
    '--accent': highlightHex,
  };
}

/*
 * Liner green: a fixed two-colour print, deep emerald field with pale green-white ink and a
 * lightning-green accent. Used unless the window is set to take the album cover's color.
 */
const EMERALD = [11, 42, 26];
const EMERALD_INK = [234, 246, 229];
const FOREST = [3, 12, 7];

export function greenLabel() {
  let k = 0.66;
  let ink2 = mix(EMERALD_INK, EMERALD, k);
  while (contrast(ink2, EMERALD) < 4.6 && k < 0.96) {
    k += 0.04;
    ink2 = mix(EMERALD_INK, EMERALD, k);
  }
  return {
    '--field': toHex(EMERALD),
    '--field-deep': toHex(mix(EMERALD, FOREST, 0.55)),
    '--inset': toHex(mix(EMERALD, FOREST, 0.12)),
    '--ink': toHex(EMERALD_INK),
    '--ink-2': toHex(ink2),
    '--rule': toHex(mix(EMERALD_INK, EMERALD, 0.22)),
    '--on-ink': toHex(EMERALD),
    '--accent': '#44ff83',
  };
}

export const LINER_GREEN_COLORS = { lyricText: '#effbea', highlight: '#44ff83', secondaryText: '#8fb89a' };
