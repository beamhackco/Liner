function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [r * 255, g * 255, b * 255];
}

export function extractPaletteFromDataUrl(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 24, 24);
        const { data } = ctx.getImageData(0, 0, 24, 24);

        let bestSat = -1;
        let accent = [56, 189, 248];
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;

        // 18 hue buckets (20 deg each) to extract two distinct vibrant rim colors
        const buckets = Array.from({ length: 18 }, () => ({
          weight: 0,
          r: 0,
          g: 0,
          b: 0,
        }));

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          count++;
          const [h, s, l] = rgbToHsl(r, g, b);
          if (l > 0.22 && l < 0.82 && s > bestSat) {
            bestSat = s;
            accent = [r, g, b];
          }
          if (l > 0.14 && l < 0.88 && s > 0.18) {
            const idx = Math.min(17, Math.floor(h * 18));
            const w = s * s * (1 - Math.abs(l - 0.5) * 1.15);
            if (w > 0) {
              buckets[idx].weight += w;
              buckets[idx].r += r * w;
              buckets[idx].g += g * w;
              buckets[idx].b += b * w;
            }
          }
        }

        const [ah, as, al] = rgbToHsl(accent[0], accent[1], accent[2]);
        const brightAccent = hslToRgb(ah, Math.max(0.55, as), Math.max(0.56, Math.min(0.68, al)));
        const secondary = hslToRgb(ah, Math.min(0.35, as), 0.72);
        const avgR = count ? sumR / count : 15;
        const avgG = count ? sumG / count : 23;
        const avgB = count ? sumB / count : 42;
        const [bh, bs] = rgbToHsl(avgR, avgG, avgB);
        const bgTint = hslToRgb(bh, Math.min(0.45, bs), 0.1);

        // Pick primary and well-separated secondary colors for ambient rim lighting
        const ranked = buckets
          .map((bk, idx) => ({ idx, ...bk }))
          .filter((bk) => bk.weight > 0)
          .sort((a, b) => b.weight - a.weight);

        let rimPrimaryRgb = brightAccent;
        let rimSecondaryRgb = hslToRgb((ah + 0.14) % 1, Math.max(0.65, as), 0.5);

        if (ranked.length > 0) {
          const p = ranked[0];
          const [ph, ps, pl] = rgbToHsl(p.r / p.weight, p.g / p.weight, p.b / p.weight);
          rimPrimaryRgb = hslToRgb(ph, Math.max(0.75, Math.min(1, ps * 1.18)), Math.max(0.48, Math.min(0.62, pl)));

          // Find strongest bucket at least 2 buckets (~40 deg) away in circular hue space
          const second = ranked.find((cand) => {
            const dist = Math.min(Math.abs(cand.idx - p.idx), 18 - Math.abs(cand.idx - p.idx));
            return dist >= 2 && cand.weight >= p.weight * 0.12;
          });
          if (second) {
            const [sh, ss, sl] = rgbToHsl(
              second.r / second.weight,
              second.g / second.weight,
              second.b / second.weight
            );
            rimSecondaryRgb = hslToRgb(sh, Math.max(0.72, Math.min(1, ss * 1.15)), Math.max(0.45, Math.min(0.6, sl)));
          } else {
            rimSecondaryRgb = hslToRgb((ph + 0.12) % 1, Math.max(0.72, ps), Math.max(0.38, pl * 0.82));
          }
        }

        resolve({
          lyricText: '#f8fafc',
          highlight: rgbToHex(...brightAccent),
          secondaryText: rgbToHex(...secondary),
          ambientTint: rgbToHex(...bgTint),
          rimPrimary: rgbToHex(...rimPrimaryRgb),
          rimSecondary: rgbToHex(...rimSecondaryRgb),
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
