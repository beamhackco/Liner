import React from 'react';

/*
 * Word themes for the Flow style: when a sung word matches a theme (fire, rain, love…),
 * it gets that theme's colors, particles and motion instead of the plain highlight.
 * Everything is a pure function of time since the word started, so it stays in sync on seek.
 */

function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function easeOutCubic(t) {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function mix(a, b, t) {
  if (t >= 0.995) return a;
  if (t <= 0.005) return b;
  return `color-mix(in srgb, ${a} ${(t * 100).toFixed(1)}%, ${b})`;
}

function alpha(color, a) {
  return mix(color, 'transparent', a);
}

const THEMES = {
  fire: {
    colors: ['#fff6c2', '#ffc93c', '#ff7a1a', '#e0262b'],
    glow: '#ff5a14',
    words: 'fire fires burn burns burning burnin burned burnt flame flames flamin blaze blazing hot heat lit smoke smokin smoking ignite inferno hell',
  },
  water: {
    colors: ['#e6fbff', '#7fd8ff', '#2a8cff'],
    glow: '#3aa8ff',
    words: 'rain raining rainin rainy water waters ocean oceans sea seas tear tears teardrop cry crying cryin wave waves drown drowning drownin drop drops wet river flood swim splash storm',
  },
  stars: {
    colors: ['#ffffff', '#fff3b8', '#ffd86b'],
    glow: '#ffe38a',
    words: 'star stars starlight superstar shine shining shinin sparkle sparkling glitter diamond diamonds twinkle bright',
  },
  love: {
    colors: ['#ffd1e3', '#ff6fa8', '#ff2e74'],
    glow: '#ff4d8d',
    words: 'love lovin loving loved lover lovers heart hearts heartbeat kiss kisses baby babe darling darlin honey romance valentine crush',
  },
  electric: {
    colors: ['#ffffff', '#fff36b', '#5ee7ff'],
    glow: '#9ef0ff',
    words: 'electric neon lightning thunder shock shocked energy power powerful voltage spark sparks wild crazy insane charge static buzz',
  },
  ice: {
    colors: ['#ffffff', '#d6f4ff', '#8fd3ff'],
    glow: '#b8ecff',
    words: 'ice icy cold colder freeze freezing frozen snow snowing winter chill chills frost frosty',
  },
  gold: {
    colors: ['#fff4c4', '#ffd34d', '#c98b12', '#ffe58a'],
    glow: '#ffc83d',
    words: 'gold golden money cash rich richer dollar dollars bands racks million millions billion bank paid coins treasure crown king queen',
  },
  night: {
    colors: ['#ffffff', '#d9e2f2', '#9aa9c7'],
    glow: '#c9d6ff',
    words: 'moon moonlight midnight night nights tonight dark darkness shadow shadows silver ghost',
  },
  sun: {
    colors: ['#fffbe0', '#ffd75e', '#ff9d2e'],
    glow: '#ffb347',
    words: 'sun sunny sunshine sunrise sunset morning light lights daylight day summer glow glowing',
  },
  sky: {
    colors: ['#ffffff', '#d9d4ff', '#9fc3ff'],
    glow: '#b7b4ff',
    words: 'sky skies dream dreams dreaming dreamin cloud clouds fly flying flyin wind air float floating heaven angel angels high higher wings',
  },
  music: {
    colors: ['#7cf7ff', '#b98bff', '#ff7ad9'],
    glow: '#b98bff',
    words: 'music song songs sing singing singin dance dancing dancin beat beats bass sound playing melody rhythm drum drums radio party groove',
  },
  speed: {
    colors: ['#ffffff', '#9af2ff', '#38bdf8'],
    glow: '#6ee7ff',
    words: 'run running runnin fast faster speed race racing chasing chase drive driving road rush zoom highway escape ride riding',
  },
  boom: {
    colors: ['#ffffff', '#ffd25e', '#ff4b2b'],
    glow: '#ff6b3d',
    words: 'boom bang explode exploding explosion bomb crash smash pop blast',
  },
};

/* For the Emoji setting: each theme with a label, sample words and a few system-emoji picks. */
export const FLOW_THEME_LIST = [
  { id: 'fire', label: 'Fire', suggestions: ['🔥', '🌶️', '💯'] },
  { id: 'water', label: 'Water', suggestions: ['💧', '🌊', '😭'] },
  { id: 'stars', label: 'Stars', suggestions: ['⭐', '✨', '🌟'] },
  { id: 'love', label: 'Love', suggestions: ['❤️', '💖', '😍'] },
  { id: 'electric', label: 'Electric', suggestions: ['⚡', '🔌', '🤯'] },
  { id: 'ice', label: 'Ice', suggestions: ['🧊', '❄️', '🥶'] },
  { id: 'gold', label: 'Gold', suggestions: ['💰', '👑', '💎'] },
  { id: 'night', label: 'Night', suggestions: ['🌙', '🌌', '👻'] },
  { id: 'sun', label: 'Sun', suggestions: ['☀️', '🌅', '😎'] },
  { id: 'sky', label: 'Sky', suggestions: ['☁️', '🕊️', '🌈'] },
  { id: 'music', label: 'Music', suggestions: ['🎵', '🎧', '🎤'] },
  { id: 'speed', label: 'Speed', suggestions: ['💨', '🏎️', '🚀'] },
  { id: 'boom', label: 'Boom', suggestions: ['💥', '🧨', '💣'] },
].map((t) => ({ ...t, sample: THEMES[t.id].words.split(' ').slice(0, 4).join(', ') }));

const WORD_TO_THEME = new Map();
Object.entries(THEMES).forEach(([id, t]) => {
  t.id = id;
  t.words.split(' ').forEach((w) => WORD_TO_THEME.set(w, t));
});

export function flowWordTheme(text) {
  const clean = (text || '').toLowerCase().replace(/[^a-z']/g, '').replace(/'s$/, '').replace(/'/g, '');
  if (!clean) return null;
  return WORD_TO_THEME.get(clean) || (clean.endsWith('s') && WORD_TO_THEME.get(clean.slice(0, -1))) || null;
}

/* ---------- small vector sprites ---------- */
const STAR_PATH = 'M12 1 L14.2 9.8 L23 12 L14.2 14.2 L12 23 L9.8 14.2 L1 12 L9.8 9.8 Z';
const HEART_PATH = 'M12 21s-8-5.1-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.9-8 11-8 11z';
const FLAKE_PATH = 'M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9.5 3.8 12 6l2.5-2.2M9.5 20.2 12 18l2.5 2.2';

function Sprite({ path, size, color, stroke, style }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} style={style}>
      {stroke ? (
        <path d={path} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <path d={path} fill={color} />
      )}
    </svg>
  );
}

/* Looping particle clock: particle i lives through u = 0..1 every `period` ms, phase-shifted. */
function loopU(since, period, i, seed) {
  return (since / period + hash01(seed + i * 1.37)) % 1;
}

function pos(xPct, yPct, dx, dy, extra = '') {
  return {
    left: `${xPct.toFixed(1)}%`,
    top: `${yPct.toFixed(1)}%`,
    transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) ${extra}`,
  };
}

/**
 * Returns { fill, back, front, motion } for a themed sung word.
 * fill: CSS gradient for the sung part of the word; back/front: particle elements; motion: extra transform.
 */
export function renderFlowTheme(theme, { since, env, seed, small, base, reducedMotion, colorEnv = env }) {
  // Colors use colorEnv (kept at 1 so a themed word stays themed); particles fade with env.
  const c = theme.colors.map((col) => mix(col, base, colorEnv));
  const r = (i, k) => hash01(seed + i * 13.7 + k * 3.1);
  const back = [];
  const front = [];
  let motion = '';
  let fill;
  const anim = !reducedMotion && env > 0.01;
  const scale = small ? 0.75 : 1;

  switch (theme.id) {
    case 'fire': {
      const f = anim ? Math.sin(since / 70) * 6 + Math.sin(since / 31) * 3 : 0;
      fill = `linear-gradient(0deg, ${c[3]} ${(5 + f).toFixed(1)}%, ${c[2]} ${(38 + f).toFixed(1)}%, ${c[1]} ${(68 + f).toFixed(1)}%, ${c[0]} 100%)`;
      if (anim) {
        back.push(
          <span
            key="aura"
            className="fxt-aura"
            style={{
              background: `radial-gradient(ellipse at 50% 85%, ${alpha(theme.glow, 0.55)}, transparent 70%)`,
              opacity: (env * (0.7 + 0.3 * Math.sin(since / 45))).toFixed(3),
              transform: `scale(${(1.05 + 0.08 * Math.sin(since / 60)).toFixed(3)}, ${(1.1 + 0.12 * Math.sin(since / 38)).toFixed(3)})`,
            }}
          />
        );
        for (let i = 0; i < 12; i++) {
          const u = loopU(since, 900, i, seed);
          const size = (2.5 + r(i, 3) * 3.5) * (1 - u * 0.7) * scale;
          const col = u < 0.3 ? '#fff2a8' : u < 0.6 ? '#ffae2b' : '#ff4a1c';
          front.push(
            <span
              key={`e${i}`}
              className="fxt-dot"
              style={{
                ...pos(5 + r(i, 1) * 90, 80, Math.sin(u * 7 + i) * 8, -u * (50 + r(i, 2) * 40) * scale),
                width: `${size.toFixed(1)}px`,
                height: `${size.toFixed(1)}px`,
                backgroundColor: col,
                boxShadow: `0 0 6px ${col}`,
                opacity: ((1 - u) * env).toFixed(3),
              }}
            />
          );
        }
        const k = Math.floor(since / 50);
        motion = `translate(${((hash01(k + seed) - 0.5) * 1.2 * env).toFixed(2)}px, 0)`;
      }
      break;
    }
    case 'water': {
      const w = anim ? Math.sin(since / 200) * 15 : 0;
      fill = `linear-gradient(90deg, ${c[0]} 0%, ${c[1]} ${(30 + w).toFixed(1)}%, ${c[2]} ${(62 + w).toFixed(1)}%, ${c[1]} 100%)`;
      if (anim) {
        for (let i = 0; i < 10; i++) {
          const u = loopU(since, 700, i, seed);
          const fade = u < 0.85 ? 1 : (1 - u) / 0.15;
          front.push(
            <span
              key={`d${i}`}
              className="fxt-drop"
              style={{
                ...pos(r(i, 1) * 100, 0, 0, -50 + u * 90, 'rotate(12deg)'),
                height: `${((10 + r(i, 2) * 8) * scale).toFixed(1)}px`,
                opacity: (env * fade * 0.9).toFixed(3),
              }}
            />
          );
        }
        for (let i = 0; i < 3; i++) {
          const u = (since / 1100 + i / 3) % 1;
          const size = (10 + u * 50) * scale;
          back.push(
            <span
              key={`r${i}`}
              className="fxt-ring"
              style={{
                left: `${20 + i * 30}%`,
                top: '92%',
                width: `${size.toFixed(1)}px`,
                height: `${(size * 0.3).toFixed(1)}px`,
                marginLeft: `${(-size / 2).toFixed(1)}px`,
                marginTop: `${(-size * 0.15).toFixed(1)}px`,
                borderColor: '#9fdcff',
                opacity: ((1 - u) * env * 0.8).toFixed(3),
              }}
            />
          );
        }
        motion = `translate(0, ${(Math.sin(since / 180) * 1.5).toFixed(2)}px)`;
      }
      break;
    }
    case 'stars': {
      fill = `linear-gradient(120deg, ${c[0]} 0%, ${c[1]} 45%, ${c[2]} 100%)`;
      if (anim) {
        for (let i = 0; i < 7; i++) {
          const u = loopU(since, 1000, i, seed);
          const tw = Math.sin(u * Math.PI);
          front.push(
            <span key={`s${i}`} className="fxt-sprite" style={{ ...pos(-8 + r(i, 1) * 116, -25 + r(i, 2) * 150, 0, 0, `rotate(${(u * 90).toFixed(1)}deg) scale(${tw.toFixed(3)})`), opacity: (env * tw).toFixed(3) }}>
              <Sprite path={STAR_PATH} size={(8 + r(i, 3) * 9) * scale} color={i % 2 ? '#ffffff' : '#ffd86b'} />
            </span>
          );
        }
      }
      break;
    }
    case 'love': {
      fill = `linear-gradient(90deg, ${c[0]} 0%, ${c[1]} 45%, ${c[2]} 100%)`;
      if (anim) {
        for (let i = 0; i < 6; i++) {
          const u = loopU(since, 1300, i, seed);
          const sc = Math.min(1.1, 0.4 + u * 0.9);
          front.push(
            <span key={`h${i}`} className="fxt-sprite" style={{ ...pos(15 + r(i, 1) * 70, 55, Math.sin(u * 5 + i) * 10, -u * (55 + r(i, 2) * 35) * scale, `scale(${sc.toFixed(3)})`), opacity: (Math.pow(1 - u, 1.2) * env).toFixed(3) }}>
              <Sprite path={HEART_PATH} size={(12 + r(i, 3) * 6) * scale} color={i % 2 ? '#ff6fa8' : '#ff2e74'} />
            </span>
          );
        }
        const b = since % 700;
        const beat = Math.exp(-Math.pow(b / 60, 2)) + 0.6 * Math.exp(-Math.pow((b - 180) / 60, 2));
        motion = `scale(${(1 + 0.07 * beat * env).toFixed(4)})`;
      }
      break;
    }
    case 'electric': {
      const k = Math.floor(since / 60);
      const flick = anim && hash01(k + seed) > 0.75;
      fill = flick
        ? `linear-gradient(90deg, ${c[0]} 0%, ${c[0]} 100%)`
        : `linear-gradient(90deg, ${c[2]} 0%, ${c[1]} 50%, ${c[2]} 100%)`;
      if (anim) {
        for (let i = 0; i < 3; i++) {
          const off = r(i, 1) * 400;
          const cycle = Math.floor((since + off) / 260);
          if ((since + off) % 260 > 70) continue;
          const x0 = 10 + r(i, cycle) * 80;
          let x = x0;
          const pts = [];
          for (let j = 0; j <= 6; j++) {
            pts.push(`${x.toFixed(1)},${(j * (100 / 6)).toFixed(1)}`);
            x = x0 + (hash01(seed + cycle * 7.1 + j * 2.3 + i) - 0.5) * 22;
          }
          back.push(
            <svg key={`b${i}-${cycle}`} className="fxt-bolt" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ opacity: env }}>
              <polyline points={pts.join(' ')} fill="none" stroke="#ffffff" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="bevel" />
            </svg>
          );
        }
        const jk = Math.floor(since / 40);
        motion = `translate(${((hash01(jk + seed) - 0.5) * 3 * env).toFixed(2)}px, ${((hash01(jk * 1.7 + seed) - 0.5) * 2 * env).toFixed(2)}px)`;
      }
      break;
    }
    case 'ice': {
      fill = `linear-gradient(180deg, ${c[0]} 0%, ${c[1]} 50%, ${c[2]} 100%)`;
      if (anim) {
        for (let i = 0; i < 9; i++) {
          const u = loopU(since, 1600, i, seed);
          front.push(
            <span key={`f${i}`} className="fxt-sprite" style={{ ...pos(r(i, 1) * 100, 0, Math.sin(u * 4 + i) * 6, -40 + u * 90, `rotate(${(u * 180).toFixed(1)}deg)`), opacity: (env * Math.sin(u * Math.PI)).toFixed(3) }}>
              <Sprite path={FLAKE_PATH} size={(7 + r(i, 2) * 6) * scale} color="#e8f8ff" stroke />
            </span>
          );
        }
      }
      break;
    }
    case 'gold': {
      fill = `linear-gradient(180deg, ${c[0]} 0%, ${c[1]} 40%, ${c[2]} 55%, ${c[3]} 72%, ${c[1]} 100%)`;
      if (anim) {
        for (let i = 0; i < 6; i++) {
          const u = loopU(since, 1100, i, seed);
          const size = (9 + r(i, 3) * 4) * scale;
          front.push(
            <span
              key={`c${i}`}
              className="fxt-coin"
              style={{
                ...pos(20 + r(i, 1) * 60, 40, (r(i, 2) - 0.5) * 70 * u, (-90 * u + 130 * u * u) * scale, `scaleX(${Math.cos(u * 14 + i).toFixed(3)})`),
                width: `${size.toFixed(1)}px`,
                height: `${size.toFixed(1)}px`,
                opacity: (env * (u < 0.8 ? 1 : (1 - u) * 5)).toFixed(3),
              }}
            />
          );
        }
      }
      break;
    }
    case 'night': {
      fill = `linear-gradient(180deg, ${c[0]} 0%, ${c[1]} 55%, ${c[2]} 100%)`;
      if (anim) {
        back.push(
          <span
            key="halo"
            className="fxt-halo"
            style={{
              borderColor: alpha(theme.glow, 0.5),
              boxShadow: `0 0 18px ${alpha(theme.glow, 0.35)}, inset 0 0 12px ${alpha(theme.glow, 0.25)}`,
              opacity: (env * 0.85).toFixed(3),
              transform: `scale(${(0.96 + 0.05 * Math.sin(since / 300)).toFixed(3)})`,
            }}
          />
        );
        for (let i = 0; i < 6; i++) {
          const u = loopU(since, 1800, i, seed);
          const tw = Math.sin(u * Math.PI);
          front.push(
            <span key={`n${i}`} className="fxt-dot" style={{ ...pos(-10 + r(i, 1) * 120, -30 + r(i, 2) * 160, 0, 0), width: '3px', height: '3px', backgroundColor: '#eef2ff', boxShadow: '0 0 6px #c9d6ff', opacity: (env * tw).toFixed(3) }} />
          );
        }
      }
      break;
    }
    case 'sun': {
      fill = `linear-gradient(90deg, ${c[2]} 0%, ${c[1]} 35%, ${c[0]} 55%, ${c[1]} 75%, ${c[2]} 100%)`;
      if (anim) {
        const rays = [];
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const r1 = 20 + (i % 2) * 3;
          rays.push(<line key={i} x1={Math.cos(a) * r1} y1={Math.sin(a) * r1} x2={Math.cos(a) * 47} y2={Math.sin(a) * 47} />);
        }
        back.push(
          <svg key="rays" className="fxt-rays" viewBox="-50 -50 100 100" style={{ opacity: env * 0.8, transform: `rotate(${(since / 40).toFixed(1)}deg)` }}>
            <g stroke={alpha(theme.glow, 0.7)} strokeWidth="2" strokeLinecap="round">
              {rays}
            </g>
          </svg>
        );
      }
      break;
    }
    case 'sky': {
      fill = `linear-gradient(180deg, ${c[0]} 0%, ${c[1]} 55%, ${c[2]} 100%)`;
      if (anim) {
        for (let i = 0; i < 4; i++) {
          const u = loopU(since, 2200, i, seed);
          back.push(
            <span
              key={`w${i}`}
              className="fxt-wisp"
              style={{
                left: `${(-30 + u * 160).toFixed(1)}%`,
                top: `${10 + i * 24}%`,
                width: `${((36 + r(i, 1) * 24) * scale).toFixed(1)}px`,
                opacity: (env * Math.sin(u * Math.PI) * 0.8).toFixed(3),
              }}
            />
          );
        }
        motion = `translate(0, ${(-3 - 3 * Math.sin(since / 350)) * env}px)`;
      }
      break;
    }
    case 'music': {
      const o = anim ? (since / 12) % 100 : 0;
      const stops = [-100, -66, -33, 0, 33, 66, 100].map((p, i) => `${c[i % 3]} ${(p + o).toFixed(1)}%`);
      fill = `linear-gradient(90deg, ${stops.join(', ')})`;
      if (anim) {
        const glyphs = ['♪', '♫', '♬'];
        for (let i = 0; i < 6; i++) {
          const u = loopU(since, 1200, i, seed);
          front.push(
            <span
              key={`m${i}`}
              className="fxt-note"
              style={{
                ...pos(10 + r(i, 1) * 80, 45, Math.sin(u * 6 + i) * 12, -u * 60 * scale, `rotate(${(Math.sin(u * 4) * 20).toFixed(1)}deg)`),
                color: theme.colors[i % 3],
                fontSize: `${((14 + r(i, 2) * 6) * scale).toFixed(1)}px`,
                opacity: (env * (1 - u)).toFixed(3),
              }}
            >
              {glyphs[i % 3]}
            </span>
          );
        }
      }
      break;
    }
    case 'speed': {
      fill = `linear-gradient(90deg, ${c[2]} 0%, ${c[1]} 50%, ${c[0]} 100%)`;
      if (anim) {
        for (let i = 0; i < 6; i++) {
          const u = loopU(since, 420, i, seed);
          back.push(
            <span
              key={`l${i}`}
              className="fxt-streak"
              style={{
                left: '-6%',
                top: `${15 + r(i, 1) * 70}%`,
                width: `${((30 + r(i, 2) * 40) * scale).toFixed(1)}px`,
                transform: `translate3d(${(-u * 80 - 20).toFixed(1)}px, 0, 0)`,
                opacity: (env * (1 - u)).toFixed(3),
              }}
            />
          );
        }
      }
      // The lean stays after the word is sung, like the color.
      motion = `skewX(-10deg)`;
      break;
    }
    case 'boom': {
      fill = `radial-gradient(circle at 50% 50%, ${c[0]} 0%, ${c[1]} 45%, ${c[2]} 100%)`;
      if (anim) {
        [0, 120].forEach((delay, i) => {
          const t = (since - delay) / 520;
          if (t < 0 || t >= 1) return;
          back.push(
            <span
              key={`sw${i}`}
              className="fxt-shock"
              style={{
                borderColor: i ? '#ffd25e' : '#ff6b3d',
                transform: `scale(${(1 + easeOutCubic(t) * 9).toFixed(3)})`,
                opacity: (1 - t).toFixed(3),
              }}
            />
          );
        });
        const dt = since / 700;
        if (dt < 1) {
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2 + r(i, 1) * 0.6;
            const d = easeOutCubic(dt) * (50 + r(i, 2) * 40) * scale;
            front.push(
              <span
                key={`x${i}`}
                className="fxt-dot"
                style={{
                  ...pos(50, 50, Math.cos(a) * d * 1.5, Math.sin(a) * d + dt * dt * 40),
                  width: `${(4 + r(i, 3) * 4).toFixed(1)}px`,
                  height: `${(4 + r(i, 3) * 4).toFixed(1)}px`,
                  backgroundColor: i % 2 ? '#ffd25e' : '#ff4b2b',
                  boxShadow: '0 0 8px #ff6b3d',
                  opacity: (1 - dt).toFixed(3),
                }}
              />
            );
          }
        }
        const amp = 4 * Math.exp(-since / 180);
        motion = `translate(${(Math.sin(since / 18) * amp).toFixed(2)}px, ${(Math.cos(since / 23) * amp * 0.6).toFixed(2)}px)`;
      }
      break;
    }
    default:
      fill = `linear-gradient(90deg, ${c[0]}, ${c[c.length - 1]})`;
  }

  return { fill, back, front, motion };
}

/* Static theme fill (no particles or motion) for themed words on lines already sung. */
export function flowThemeFill(theme, base) {
  return renderFlowTheme(theme, { since: 0, env: 1, seed: 0, small: false, base, reducedMotion: true }).fill;
}
