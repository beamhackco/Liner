import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getFontCss } from '../data/stylesCatalog';
import { WordIcon, wordIconLabel } from '../utils/wordIcons';
import { useSmoothClock, useSpringValue } from '../hooks/useSmoothClock';
import { flowWordTheme, renderFlowTheme, flowThemeFill } from './flowThemes';
import { FlowThemeEmoji } from './flowEmoji';

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t) {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/* Frame-aware spring: steps exactly once per clock frame, whatever the render count. */
const FrameContext = createContext(undefined);
function useFrameSpring(target, dtSec, opts) {
  const frameId = useContext(FrameContext);
  return useSpringValue(target, dtSec, { ...opts, frameId });
}

/**
 * Continuous per-word energy: quick attack when the word starts, hold while it is
 * sung, then a soft release — so the previous word eases out as the next one hits
 * instead of snapping back on the same frame.
 */
function wordEnvelope(w, positionMs, attackMs = 70, releaseMs = 320) {
  const since = positionMs - w.startMs;
  if (since < 0) return 0;
  if (since < attackMs) return easeOutCubic(since / attackMs);
  const hold = Math.max(120, (w.endMs || w.startMs) - w.startMs);
  if (since <= hold) return 1;
  const r = 1 - clamp01((since - hold) / releaseMs);
  return r * r;
}

/* Sharp transient at a word's onset that decays over its own duration. */
function wordHit(w, positionMs, k) {
  const since = positionMs - w.startMs;
  if (since < 0) return 0;
  const span = Math.max(100, (w.endMs || w.startMs) - w.startMs);
  return Math.exp(-(since / span) * k);
}

/* Blend two CSS colors; `t` = weight of `a`. Chromium handles 8-digit hex fine. */
function mixColor(a, b, t) {
  if (t >= 0.995) return a;
  if (t <= 0.005) return b;
  return `color-mix(in srgb, ${a} ${(t * 100).toFixed(1)}%, ${b})`;
}

function fadeColor(color, t) {
  return mixColor(color, 'transparent', t);
}

function getActiveState(lines, positionMs) {
  if (!lines || lines.length === 0) {
    return { lineIndex: -1, line: null, wordIndex: -1, wordProgress: 0, lineOpacity: 0, lineRise: 0 };
  }
  let lineIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    if (positionMs >= lines[i].startMs - 110) {
      lineIndex = i;
    } else {
      break;
    }
  }
  if (lineIndex === -1) {
    return { lineIndex: -1, line: null, wordIndex: -1, wordProgress: 0, lineOpacity: 0, lineRise: 0 };
  }

  const line = lines[lineIndex];
  const words = line.words || [];
  let wordIndex = -1;
  let wordProgress = 0;
  for (let w = 0; w < words.length; w++) {
    if (positionMs >= words[w].startMs) {
      wordIndex = w;
      const span = Math.max(100, words[w].endMs - words[w].startMs);
      wordProgress = clamp01((positionMs - words[w].startMs) / span);
    } else {
      break;
    }
  }

  const enterT = easeOutCubic((positionMs - (line.startMs - 110)) / 320);
  // Fade out against whichever comes first — the line's own end or the moment the
  // next line takes over — so a long endMs never gets hard-cut at full opacity.
  const nextLine = lines[lineIndex + 1];
  let exitAt = line.endMs || line.startMs + 3000;
  if (nextLine) exitAt = Math.min(exitAt, nextLine.startMs - 110);
  const exitWindow = Math.max(60, Math.min(240, (exitAt - line.startMs) * 0.35));
  const exitMs = exitAt - positionMs;
  const exitT = exitMs < exitWindow ? easeOutCubic(exitMs / exitWindow) : 1;
  const lineOpacity = Math.max(0.08, Math.min(1, enterT * exitT));
  const lineRise = lerp(14, 0, enterT);

  return { lineIndex, line, wordIndex, wordProgress, lineOpacity, lineRise };
}

/* 1. SHIP — Words land one by one on a continuously drifting 3D wall */
function ShipStyle({ line, positionMs, palette }) {
  const words = line.words || [];
  const t = positionMs * 0.00075;
  const rx = 7.5 + Math.sin(t * 0.85) * 4.2;
  const ry = -4.5 + Math.cos(t * 0.65) * 6.2;
  const tz = Math.sin(t * 0.48) * 14;

  return (
    <div className="stage-ship">
      <div
        className="ship-wall"
        style={{
          transform: `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translate3d(0, 0, ${tz.toFixed(1)}px)`,
        }}
      >
        {words.map((w, idx) => {
          const sinceStart = positionMs - w.startMs;
          const dur = Math.max(180, w.endMs - w.startMs);
          const reveal = easeOutCubic((sinceStart + 90) / 260);
          const activeEnergy =
            sinceStart < -60
              ? 0
              : sinceStart <= dur
                ? easeOutCubic((sinceStart + 60) / 180)
                : Math.max(0, 1 - (sinceStart - dur) / 340);

          const scale = lerp(0.92, 1.0, reveal) + activeEnergy * 0.14;
          const ty = lerp(14, 0, reveal) - activeEnergy * 4;
          const tzWord = lerp(-18, 6, reveal) + activeEnergy * 42;
          const opacity = lerp(0.22, 0.78, reveal) + activeEnergy * 0.22;
          const isLit = activeEnergy > 0.35;

          return (
            <span
              key={`${line.startMs}-${idx}`}
              className="ship-word"
              style={{
                color: isLit ? palette.highlight : reveal > 0.5 ? palette.lyricText : palette.secondaryText,
                opacity: opacity.toFixed(3),
                transform: `translate3d(0, ${ty.toFixed(2)}px, ${tzWord.toFixed(2)}px) scale(${scale.toFixed(3)})`,
                textShadow: activeEnergy > 0.08 ? `0 0 ${Math.round(activeEnergy * 28)}px ${palette.highlight}66` : 'none',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* 2 & 4. FISHEYE / FISHEYE VISUAL — True spring-physics optical lens glide */
function FisheyeStyle({ line, wordIndex, dtSec, palette, withIcons }) {
  const words = line.words || [];
  const targetIdx = Math.max(0, wordIndex);
  const focusPos = useFrameSpring(targetIdx, dtSec, {
    stiffness: 155,
    damping: 21,
    resetKey: line.startMs,
  });

  return (
    <div className="stage-fisheye">
      <div className="fisheye-lens-continuous">
        {words.map((w, idx) => {
          const dist = idx - focusPos;
          if (Math.abs(dist) > 2.1) return null;
          const absDist = Math.abs(dist);
          const lens = Math.exp(-absDist * absDist * 1.55);
          const y = dist * 78;
          const scale = 0.56 + lens * 0.64;
          const opacity = clamp01(0.08 + lens * 0.94);
          const isFocus = absDist < 0.42;

          return (
            <div
              key={`${line.startMs}-${idx}`}
              className="fisheye-abs-row"
              style={{
                transform: `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`,
                opacity: opacity.toFixed(3),
                color: isFocus ? palette.highlight : palette.secondaryText,
                textShadow: lens > 0.65 ? `0 0 ${Math.round(lens * 32)}px ${palette.highlight}55` : 'none',
              }}
            >
              <span>{w.text}</span>
              {withIcons && (
                <WordIcon
                  word={w.text}
                  color={isFocus ? palette.highlight : palette.secondaryText}
                  size={isFocus ? 38 : 26}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 3. VISUAL — True spring-physics vertical stack with angled highlight block + icons */
function VisualStyle({ line, wordIndex, dtSec, palette }) {
  const words = line.words || [];
  const targetIdx = Math.max(0, wordIndex);
  const focusPos = useFrameSpring(targetIdx, dtSec, {
    stiffness: 165,
    damping: 22,
    resetKey: line.startMs,
  });

  return (
    <div className="stage-visual-continuous">
      {words.map((w, idx) => {
        const dist = idx - focusPos;
        if (Math.abs(dist) > 2.0) return null;
        const absDist = Math.abs(dist);
        const focusWeight = Math.exp(-absDist * absDist * 3.2);
        const active = absDist < 0.45;
        const past = dist < -0.45;
        const y = dist * 82;
        const scale = 0.74 + focusWeight * 0.34;
        const opacity = clamp01((past ? 0.58 : 0.28) + focusWeight * 0.72);
        const tilt = -1.6 * focusWeight;

        return (
          <div
            key={`${line.startMs}-${idx}`}
            className="visual-abs-row"
            style={{
              transform: `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)}) rotate(${tilt.toFixed(2)}deg)`,
              opacity: opacity.toFixed(3),
            }}
          >
            <span
              className={`visual-word ${active ? 'visual-word-pill' : ''}`}
              style={
                active
                  ? {
                      backgroundColor: palette.highlight,
                      color: '#06080d',
                      boxShadow: `0 12px 32px ${palette.highlight}55`,
                    }
                  : { color: past ? palette.lyricText : palette.secondaryText }
              }
            >
              {w.text}
            </span>
            <WordIcon
              word={w.text}
              color={active ? palette.highlight : palette.secondaryText}
              size={active ? 34 : 24}
            />
          </div>
        );
      })}
    </div>
  );
}

/* 5 & 6. CODESTYLE / CODESTYLE VISUAL — Fluid typed code under blinking red cursor */
function CodestyleStyle({ lines, lineIndex, wordIndex, wordProgress, palette, withIcons }) {
  const line = lines[lineIndex];
  const prevLine = lineIndex > 0 ? lines[lineIndex - 1] : null;
  const words = line.words || [];
  const revealedWords = words.slice(0, Math.max(0, wordIndex + 1));

  return (
    <div className="stage-codestyle">
      <div className="code-editor-frame">
        <div className="code-header">
          <span className="code-dot red" />
          <span className="code-dot amber" />
          <span className="code-dot green" />
          <span className="code-filename">lyrics.ts</span>
        </div>
        {prevLine && (
          <div key={`prev-${prevLine.startMs}`} className="code-line is-dim anim-slide-fade">
            <span className="code-ln">{String(lineIndex).padStart(2, '0')}</span>
            <span className="code-comment">// {prevLine.text}</span>
          </div>
        )}
        <div key={`curr-${line.startMs}`} className="code-line is-current">
          <span className="code-ln">{String(lineIndex + 1).padStart(2, '0')}</span>
          <span className="code-kw" style={{ color: palette.highlight }}>
            emit
          </span>
          <span className="code-punct">(</span>
          <span className="code-tokens">
            {revealedWords.map((w, idx) => {
              const isTyping = idx === wordIndex;
              const charCount = isTyping
                ? Math.max(1, Math.ceil(w.text.length * clamp01(wordProgress * 1.15 + 0.08)))
                : w.text.length;
              const shown = w.text.slice(0, charCount);
              return (
                <span key={`${line.startMs}-${idx}`} className="code-word">
                  <span style={{ color: isTyping ? palette.highlight : palette.lyricText }}>
                    {shown}
                  </span>
                  {withIcons && !isTyping && (
                    <WordIcon word={w.text} color={palette.secondaryText} size={18} />
                  )}
                </span>
              );
            })}
            <span className="code-cursor" />
          </span>
          <span className="code-punct">);</span>
        </div>
      </div>
    </div>
  );
}

/* 7. BRANCHES — Spring-smoothed continuously drawing glowing line */
function BranchesStyle({ line, wordIndex, wordProgress, dtSec, palette }) {
  const words = line.words || [];
  const count = Math.max(1, words.length);
  const width = 760;
  const height = 240;

  const nodes = useMemo(() => {
    return words.map((w, idx) => {
      const t = count === 1 ? 0.5 : idx / (count - 1);
      const x = 65 + t * (width - 130);
      const y = height / 2 + (idx % 2 === 0 ? -36 : 36) * Math.sin((idx + 1) * 1.15);
      return { x, y, text: w.text };
    });
  }, [line.startMs, count]);

  const rawHead = Math.max(0, Math.min(count - 1, Math.max(0, wordIndex) + wordProgress * 0.92));
  const smoothHead = useFrameSpring(rawHead, dtSec, {
    stiffness: 120,
    damping: 20,
    resetKey: line.startMs,
  });

  const fullPathD = nodes.map((n, i) => `${i === 0 ? 'M' : 'L'} ${n.x} ${n.y}`).join(' ');

  let activePathD = '';
  if (nodes.length > 0 && wordIndex >= 0) {
    const whole = Math.min(nodes.length - 1, Math.floor(smoothHead));
    const frac = clamp01(smoothHead - whole);
    const pts = nodes.slice(0, whole + 1).map((n) => ({ x: n.x, y: n.y }));
    if (whole + 1 < nodes.length && frac > 0.001) {
      pts.push({
        x: lerp(nodes[whole].x, nodes[whole + 1].x, frac),
        y: lerp(nodes[whole].y, nodes[whole + 1].y, frac),
      });
    }
    activePathD = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
  }

  return (
    <div className="stage-svg-scene">
      <svg viewBox={`0 0 ${width} ${height}`} className="scene-svg">
        <path d={fullPathD} fill="none" stroke={`${palette.secondaryText}2a`} strokeWidth="2.5" strokeLinecap="round" />
        {activePathD && (
          <>
            <path d={activePathD} fill="none" stroke={palette.highlight} strokeWidth="9" strokeLinecap="round" opacity="0.22" />
            <path d={activePathD} fill="none" stroke={palette.highlight} strokeWidth="3.5" strokeLinecap="round" />
          </>
        )}
        {nodes.map((n, idx) => {
          const dist = Math.abs(idx - smoothHead);
          const energy = Math.exp(-dist * dist * 3.5);
          const lit = idx <= smoothHead + 0.12;
          const labelY = idx % 2 === 0 ? n.y - 22 : n.y + 32;
          return (
            <g key={idx}>
              {energy > 0.08 && (
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={(7 + energy * 14).toFixed(1)}
                  fill={palette.highlight}
                  opacity={(energy * 0.24).toFixed(3)}
                />
              )}
              <circle
                cx={n.x}
                cy={n.y}
                r={(lit ? 5.5 + energy * 4 : 4).toFixed(1)}
                fill={energy > 0.45 ? palette.highlight : lit ? palette.lyricText : `${palette.secondaryText}55`}
              />
              <text
                x={n.x}
                y={labelY}
                textAnchor="middle"
                fill={energy > 0.45 ? palette.highlight : lit ? palette.lyricText : `${palette.secondaryText}55`}
                fontSize={(15.5 + energy * 6.5).toFixed(1)}
                fontWeight={energy > 0.45 ? '700' : '500'}
              >
                {n.text}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* 8. CONSTELLATION — Spring-smoothed star-to-star beam drawing */
function ConstellationStyle({ line, wordIndex, wordProgress, positionMs, dtSec, palette }) {
  const words = line.words || [];
  const width = 760;
  const height = 270;

  const stars = useMemo(() => {
    const seed = (line.startMs % 97) + 1;
    return words.map((w, idx) => {
      const t = words.length <= 1 ? 0.5 : idx / (words.length - 1);
      const x = 75 + t * (width - 150);
      const jitter = Math.sin((idx + 1) * 2.1 + seed) * 62;
      const y = height / 2 + jitter;
      return { x, y, text: w.text };
    });
  }, [line.startMs, words.length]);

  const smoothHead = useFrameSpring(
    Math.max(0, Math.min(stars.length - 1, Math.max(0, wordIndex) + wordProgress * 0.92)),
    dtSec,
    { stiffness: 125, damping: 20, resetKey: line.startMs }
  );

  const pulse = 0.5 + 0.5 * Math.sin(positionMs * 0.0045);

  return (
    <div className="stage-svg-scene">
      <svg viewBox={`0 0 ${width} ${height}`} className="scene-svg">
        {Array.from({ length: 18 }).map((_, i) => (
          <circle
            key={`bg-${i}`}
            cx={(i * 97) % width}
            cy={((i * 53) % (height - 20)) + 10}
            r={i % 3 === 0 ? 1.6 : 1}
            fill="#ffffff"
            opacity={(0.12 + 0.16 * (0.5 + 0.5 * Math.sin(positionMs * 0.002 + i))).toFixed(2)}
          />
        ))}
        {stars.map((s, idx) => {
          if (idx === 0) return null;
          const draw = clamp01(smoothHead - (idx - 1));
          if (draw <= 0.01) return null;
          const prev = stars[idx - 1];
          return (
            <line
              key={`edge-${idx}`}
              x1={prev.x}
              y1={prev.y}
              x2={lerp(prev.x, s.x, draw)}
              y2={lerp(prev.y, s.y, draw)}
              stroke={palette.highlight}
              strokeWidth="1.9"
              strokeDasharray="4 3"
              opacity="0.88"
            />
          );
        })}
        {stars.map((s, idx) => {
          const dist = Math.abs(idx - smoothHead);
          const energy = Math.exp(-dist * dist * 3.5);
          const lit = idx <= smoothHead + 0.15;
          return (
            <g key={`star-${idx}`}>
              {energy > 0.08 && (
                <circle
                  cx={s.x}
                  cy={s.y}
                  r={(10 + energy * (10 + pulse * 5)).toFixed(1)}
                  fill={palette.highlight}
                  opacity={(energy * 0.28).toFixed(3)}
                />
              )}
              <circle
                cx={s.x}
                cy={s.y}
                r={(lit ? 4 + energy * 3.2 : 2.5).toFixed(1)}
                fill={energy > 0.45 ? '#ffffff' : lit ? palette.highlight : '#94a3b855'}
              />
              <text
                x={s.x}
                y={s.y + (idx % 2 === 0 ? -16 : 24)}
                textAnchor="middle"
                fill={energy > 0.45 ? '#ffffff' : lit ? palette.lyricText : `${palette.secondaryText}55`}
                fontSize={(15 + energy * 5.5).toFixed(1)}
                fontWeight={energy > 0.45 ? '700' : '500'}
              >
                {s.text}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* 9. NATIVE MESSAGES — Fixed native phone UI chat bubbles */
function NativeMessagesStyle({ lines, lineIndex, wordIndex, trackArtist }) {
  const recent = lines.slice(Math.max(0, lineIndex - 2), lineIndex + 1);
  return (
    <div className="stage-native-phone">
      <div className="phone-topbar">
        <div className="phone-avatar">{(trackArtist || 'B')[0].toUpperCase()}</div>
        <div className="phone-contact">{trackArtist || 'Now Playing'}</div>
      </div>
      <div className="messages-thread">
        {recent.map((ln, idx) => {
          const isCurrent = idx === recent.length - 1;
          const outgoing = (lineIndex - (recent.length - 1 - idx)) % 2 === 0;
          return (
            <div
              key={ln.startMs}
              className={`msg-bubble ${outgoing ? 'msg-out' : 'msg-in'} ${isCurrent ? 'is-current anim-card-spring' : 'is-past'}`}
            >
              {isCurrent
                ? (ln.words || []).map((w, wIdx) => (
                    <span
                      key={wIdx}
                      className={`msg-word ${wIdx <= wordIndex ? 'is-lit' : 'is-dim'}`}
                    >
                      {w.text}{' '}
                    </span>
                  ))
                : ln.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 10. NATIVE NOTIFICATIONS — Stacked lock-screen notifications */
function NativeNotificationsStyle({ lines, lineIndex, wordIndex, trackTitle }) {
  const recent = lines.slice(Math.max(0, lineIndex - 2), lineIndex + 1).reverse();
  return (
    <div className="stage-native-notifs">
      {recent.map((ln, idx) => {
        const isCurrent = idx === 0;
        return (
          <div
            key={ln.startMs}
            className={`notif-card ${isCurrent ? 'is-current anim-card-spring' : 'is-stacked'}`}
          >
            <div className="notif-head">
              <span className="notif-app-dot" />
              <span className="notif-app">{trackTitle || 'Liner'}</span>
              <span className="notif-time">{isCurrent ? 'now' : `${idx * 4}s ago`}</span>
            </div>
            <div className="notif-body">
              {isCurrent
                ? (ln.words || []).map((w, wIdx) => (
                    <span
                      key={wIdx}
                      className={`msg-word ${wIdx <= wordIndex ? 'is-lit' : 'is-dim'}`}
                    >
                      {w.text}{' '}
                    </span>
                  ))
                : ln.text}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* 11. HOLOGRAM — Volumetric 3D glass projection with scanlines, RGB split & emitter cone */
function ScifiHologramStyle({ line, wordIndex, wordProgress, positionMs, palette }) {
  const words = line.words || [];
  const floatY = Math.sin(positionMs * 0.0022) * 5;
  const tiltY = Math.cos(positionMs * 0.0014) * 5.5;
  const scanPos = ((positionMs * 0.06) % 140) - 20;

  return (
    <div className="stage-hologram">
      <div
        className="holo-plane"
        style={{
          borderColor: `${palette.highlight}66`,
          transform: `rotateX(9deg) rotateY(${tiltY.toFixed(2)}deg) translate3d(0, ${floatY.toFixed(1)}px, 0)`,
          boxShadow: `0 0 36px ${palette.highlight}24, inset 0 0 28px ${palette.highlight}1a`,
        }}
      >
        <div
          className="holo-scanbar"
          style={{
            top: `${scanPos.toFixed(1)}%`,
            background: `linear-gradient(180deg, transparent, ${palette.highlight}44, transparent)`,
          }}
        />
        <div className="holo-words">
          {words.map((w, idx) => {
            const started = positionMs >= w.startMs;
            const env = wordEnvelope(w, positionMs);
            const hit = wordHit(w, positionMs, 3.2);
            const shift = (1.5 + hit * 5.5) * env;
            return (
              <span
                key={`${line.startMs}-${idx}`}
                className="holo-word"
                style={{
                  color: started ? mixColor('#ffffff', palette.highlight, env) : `${palette.secondaryText}55`,
                  opacity: (started ? lerp(0.8, 1, env) : 0.28).toFixed(3),
                  transform: `scale(${(1 + env * (0.06 + hit * 0.09)).toFixed(3)})`,
                  textShadow: !started
                    ? 'none'
                    : env > 0.02
                      ? `${shift.toFixed(2)}px 0 ${fadeColor('rgba(56, 189, 248, 0.85)', env)}, -${shift.toFixed(2)}px 0 ${fadeColor('rgba(244, 63, 94, 0.8)', env)}, 0 0 ${lerp(12, 20, env).toFixed(1)}px ${mixColor(palette.highlight, `${palette.highlight}55`, env)}`
                      : `0 0 12px ${palette.highlight}55`,
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
        <div className="holo-meta" style={{ color: `${palette.highlight}bb` }}>
          <span>HOLO // PROJECTION_LINK</span>
          <span>CH-0{(wordIndex + 1) % 9}</span>
        </div>
      </div>
      <div
        className="holo-emitter-cone"
        style={{
          background: `linear-gradient(180deg, ${palette.highlight}2e, transparent)`,
        }}
      />
      <div className="holo-emitter-base" style={{ backgroundColor: palette.highlight }} />
    </div>
  );
}

/* 12. OSCILLOSCOPE — Analog CRT phosphor waveform surging on every word attack */
function ScifiOscilloscopeStyle({ line, wordIndex, wordProgress, positionMs, dtSec, palette }) {
  const words = line.words || [];
  const attack = wordIndex >= 0 ? Math.exp(-wordProgress * 3.8) : 0;
  // Stiff, slightly underdamped spring: the surge still lands in ~60ms but the
  // trace no longer teleports to full amplitude on a single frame.
  const amp = useFrameSpring(16 + attack * 38, dtSec, { stiffness: 900, damping: 42 });
  const phase = positionMs * 0.012;

  const wavePoints = [];
  const samples = 72;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = 24 + t * 672;
    const envelope = Math.sin(t * Math.PI);
    const y =
      105 +
      envelope *
        amp *
        (Math.sin(t * 18 + phase) * 0.65 +
          Math.sin(t * 37 - phase * 1.4) * 0.25 +
          Math.cos(t * 9 + phase * 0.6) * 0.2);
    wavePoints.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const poly = wavePoints.join(' ');

  return (
    <div className="stage-oscilloscope" style={{ borderColor: `${palette.highlight}44` }}>
      <svg viewBox="0 0 720 210" className="osc-svg">
        {[35, 70, 105, 140, 175].map((y) => (
          <line key={y} x1="20" y1={y} x2="700" y2={y} stroke={`${palette.highlight}18`} strokeWidth="1" />
        ))}
        {[120, 240, 360, 480, 600].map((x) => (
          <line key={x} x1={x} y1="20" x2={x} y2="190" stroke={`${palette.highlight}18`} strokeWidth="1" />
        ))}
        <polyline points={poly} fill="none" stroke={palette.highlight} strokeWidth="9" opacity="0.18" strokeLinejoin="round" />
        <polyline points={poly} fill="none" stroke={palette.highlight} strokeWidth="2.6" strokeLinejoin="round" />
      </svg>
      <div className="osc-words">
        {words.map((w, idx) => {
          const started = positionMs >= w.startMs;
          const env = wordEnvelope(w, positionMs);
          const hit = wordHit(w, positionMs, 3.8);
          return (
            <span
              key={`${line.startMs}-${idx}`}
              className="osc-word"
              style={{
                color: started ? mixColor('#ffffff', palette.highlight, env) : `${palette.secondaryText}44`,
                textShadow: env > 0.02 ? `0 0 ${(22 * env).toFixed(1)}px ${fadeColor(palette.highlight, env)}` : 'none',
                transform: `scale(${(1 + env * (0.08 + hit * 0.1)).toFixed(3)})`,
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* 13. WARP TUNNEL — Hyperspace radial starfield as words fly out of deep Z-space */
const WARP_STARS = Array.from({ length: 34 }, (_, i) => ({
  angle: (i / 34) * Math.PI * 2 + (i % 3) * 0.17,
  speed: 0.45 + (i % 5) * 0.18,
  offset: (i * 0.29) % 1,
}));

function ScifiWarpStyle({ line, wordIndex, wordProgress, positionMs, palette }) {
  const words = line.words || [];
  const activeIdx = Math.max(0, wordIndex);

  return (
    <div className="stage-warp">
      <svg viewBox="0 0 680 280" className="warp-stars-svg" aria-hidden="true">
        {WARP_STARS.map((s, i) => {
          const z = (s.offset + positionMs * 0.00055 * s.speed) % 1;
          const r1 = 18 + Math.pow(z, 2.1) * 320;
          const r2 = r1 + 10 + z * 34;
          const x1 = 340 + Math.cos(s.angle) * r1;
          const y1 = 140 + Math.sin(s.angle) * r1 * 0.56;
          const x2 = 340 + Math.cos(s.angle) * r2;
          const y2 = 140 + Math.sin(s.angle) * r2 * 0.56;
          return (
            <line
              key={i}
              x1={x1.toFixed(1)}
              y1={y1.toFixed(1)}
              x2={x2.toFixed(1)}
              y2={y2.toFixed(1)}
              stroke={i % 4 === 0 ? palette.highlight : '#e2e8f0'}
              strokeWidth={(0.8 + z * 1.6).toFixed(2)}
              opacity={(z * 0.72).toFixed(2)}
              strokeLinecap="round"
            />
          );
        })}
      </svg>

      <div className="warp-word-layer">
        {words.map((w, idx) => {
          const rel = idx - (activeIdx + wordProgress * 0.65);
          if (rel < -0.95 || rel > 1.85) return null;
          const scale = rel >= 0 ? lerp(1.16, 0.26, clamp01(rel / 1.85)) : lerp(1.16, 2.05, clamp01(-rel / 0.95));
          const opacity = rel >= 0 ? lerp(1, 0.08, clamp01(rel / 1.85)) : lerp(1, 0, clamp01(-rel / 0.8));
          const y = rel * -18;
          const isFocus = Math.abs(rel) < 0.42;

          return (
            <div
              key={`${line.startMs}-${idx}`}
              className="warp-word"
              style={{
                transform: `translate3d(0, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`,
                opacity: opacity.toFixed(3),
                color: isFocus ? '#ffffff' : palette.highlight,
                textShadow: isFocus ? `0 0 32px ${palette.highlight}99` : 'none',
              }}
            >
              {w.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 14. VINYL GROOVE — Spinning analog LP record with tonearm & glowing lyric focus */
function ArtVinylStyle({ line, wordIndex, positionMs, dtSec, lineOpacity, lineRise, palette, trackTitle, trackArtist }) {
  const words = line.words || [];
  const activeIdx = Math.max(0, wordIndex);
  const spinDeg = (positionMs * 0.045) % 360;
  const focusPos = useFrameSpring(activeIdx, dtSec, {
    stiffness: 150,
    damping: 22,
    resetKey: line.startMs,
  });

  return (
    <div className="stage-vinyl">
      <div className="vinyl-disc-wrap">
        <svg viewBox="0 0 240 240" className="vinyl-svg">
          <g transform={`rotate(${spinDeg.toFixed(1)} 120 120)`}>
            <circle cx="120" cy="120" r="112" fill="#0d0f14" stroke="#272d3a" strokeWidth="2" />
            {[98, 86, 74, 62, 52].map((r) => (
              <circle key={r} cx="120" cy="120" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            ))}
            <path d="M 120 120 L 200 40 A 112 112 0 0 1 224 92 Z" fill="rgba(255,255,255,0.06)" />
            <path d="M 120 120 L 40 200 A 112 112 0 0 1 16 148 Z" fill="rgba(255,255,255,0.05)" />
            <circle cx="120" cy="120" r="38" fill={palette.highlight} />
            <circle cx="120" cy="120" r="32" fill="none" stroke="rgba(0,0,0,0.28)" strokeWidth="1.2" />
            <circle cx="120" cy="120" r="6" fill="#0b0e14" />
            <line x1="120" y1="90" x2="120" y2="106" stroke="#0b0e14" strokeWidth="2" strokeLinecap="round" />
          </g>
          <g>
            <circle cx="212" cy="36" r="12" fill="#2c3342" stroke="#64748b" strokeWidth="2" />
            <path d="M 212 36 L 194 114 L 164 148" fill="none" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="164" cy="148" r="5" fill={palette.highlight} />
          </g>
        </svg>
      </div>

      <div className="vinyl-lyric-col">
        <div className="vinyl-meta" style={{ color: palette.highlight }}>
          {trackTitle ? (trackArtist ? `${trackTitle} • ${trackArtist}` : trackTitle) : 'NOW PLAYING'}
        </div>
        <div
          className="vinyl-stack"
          style={{
            opacity: lineOpacity.toFixed(3),
            transform: `translate3d(0, ${lineRise.toFixed(2)}px, 0)`,
          }}
        >
          {words.map((w, idx) => {
            const dist = idx - focusPos;
            if (Math.abs(dist) > 2.2) return null;
            const energy = Math.exp(-dist * dist * 2.2);
            const active = Math.abs(dist) < 0.42;
            return (
              <div
                key={`${line.startMs}-${idx}`}
                className="vinyl-word-row"
                style={{
                  transform: `translate3d(0, ${(dist * 46).toFixed(1)}px, 0) scale(${(0.76 + energy * 0.34).toFixed(3)})`,
                  opacity: clamp01(0.14 + energy * 0.88).toFixed(3),
                  color: active ? palette.highlight : palette.lyricText,
                }}
              >
                {w.text}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* 15. PRISM — White beam refracting through glass prism with chromatic spectral word splits */
function ArtPrismStyle({ line, wordIndex, wordProgress, positionMs, palette }) {
  const words = line.words || [];
  const hit = Math.exp(-wordProgress * 4.2);
  const split = 2 + hit * 10;
  const shimmer = Math.sin(positionMs * 0.003) * 4;

  return (
    <div className="stage-prism">
      <svg viewBox="0 0 720 260" className="prism-bg-svg" aria-hidden="true">
        <line x1="0" y1="158" x2="292" y2="128" stroke="#ffffff" strokeWidth="3.5" opacity="0.72" />
        {[
          { y: 74, c: '#38bdf8' },
          { y: 102, c: '#34d399' },
          { y: 130, c: '#facc15' },
          { y: 158, c: '#fb923c' },
          { y: 186, c: '#f43f5e' },
        ].map((ray, i) => (
          <line
            key={i}
            x1="382"
            y1="128"
            x2="720"
            y2={ray.y + shimmer * (i - 2) * 0.4}
            stroke={ray.c}
            strokeWidth={(5 + hit * 4).toFixed(1)}
            opacity={(0.22 + hit * 0.25).toFixed(2)}
          />
        ))}
        <polygon
          points="338,44 268,182 408,182"
          fill="rgba(255,255,255,0.05)"
          stroke="rgba(255,255,255,0.48)"
          strokeWidth="1.8"
        />
      </svg>

      <div className="prism-words">
        {words.map((w, idx) => {
          const started = positionMs >= w.startMs;
          const env = wordEnvelope(w, positionMs);
          const wHit = wordHit(w, positionMs, 4.2);
          const wSplit = (2 + wHit * 10) * env;
          return (
            <span
              key={`${line.startMs}-${idx}`}
              className="prism-word"
              style={{
                color: started ? mixColor('#ffffff', palette.lyricText, env) : `${palette.secondaryText}44`,
                opacity: (started ? lerp(0.72, 1, env) : 0.28).toFixed(3),
                transform: `scale(${(1 + env * (0.06 + wHit * 0.12)).toFixed(3)})`,
                textShadow:
                  env > 0.02
                    ? `${wSplit.toFixed(1)}px 0 ${fadeColor('rgba(56, 189, 248, 0.85)', env)}, -${wSplit.toFixed(1)}px 0 ${fadeColor('rgba(244, 63, 94, 0.85)', env)}, 0 ${(wSplit * 0.4).toFixed(1)}px ${fadeColor('rgba(250, 204, 21, 0.6)', env)}`
                    : 'none',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* 16. DIA BRUTALIST — Swiss architectural grid, stark inversion block & kinetic width stretch */
function ArtBrutalistStyle({ line, lineIndex, wordIndex, positionMs, palette }) {
  const words = line.words || [];
  const activeIdx = Math.max(0, wordIndex);

  return (
    <div className="stage-brutalist">
      <div className="brutalist-meta">
        <span>SYS.GRID // {String(lineIndex + 1).padStart(2, '0')}</span>
        <span>TOKEN {String(activeIdx + 1).padStart(2, '0')}/{String(words.length).padStart(2, '0')}</span>
      </div>
      <div className="brutalist-grid">
        {words.map((w, idx) => {
          const started = positionMs >= w.startMs;
          // Short release keeps the hard Swiss "cut" feel without a one-frame snap.
          const env = wordEnvelope(w, positionMs, 40, 160);
          const since = positionMs - w.startMs;
          const span = Math.max(100, (w.endMs || w.startMs) - w.startMs);
          const wPunch = easeOutCubic(Math.min(1, (since / span) * 3.5));
          const wStretch = started ? lerp(1.22, 1.0, wPunch) : 1;
          const restColor = started ? palette.lyricText : `${palette.secondaryText}55`;
          const restBorder = started ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)';
          return (
            <span
              key={`${line.startMs}-${idx}`}
              className="brutalist-cell"
              style={{
                backgroundColor: env > 0.005 ? fadeColor(palette.highlight, env) : 'transparent',
                color: mixColor('#05070b', restColor, env),
                borderColor: mixColor('transparent', restBorder, env),
                transform: `scaleX(${lerp(1, wStretch, env).toFixed(3)})`,
              }}
            >
              {w.text.toUpperCase()}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* 17. CINEMA 35MM — Anamorphic 2.39:1 letterbox with lens flare & optical focus pull */
function ArtCinemaStyle({ line, wordIndex, positionMs, dtSec, palette }) {
  const words = line.words || [];
  const activeIdx = Math.max(0, wordIndex);
  const smoothIdx = useFrameSpring(activeIdx, dtSec, {
    stiffness: 110,
    damping: 20,
    resetKey: line.startMs,
  });

  const totalSec = Math.floor(positionMs / 1000);
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  const ff = String(Math.floor((positionMs % 1000) / 41.6)).padStart(2, '0');
  const flareX = 20 + ((smoothIdx / Math.max(1, words.length - 1)) * 60);

  return (
    <div className="stage-cinema">
      <div className="cinema-bar top">
        <span>2.39:1 ANAMORPHIC</span>
        <span>TC 00:{mm}:{ss}:{ff}</span>
      </div>
      <div className="cinema-frame">
        <div
          className="cinema-lens-flare"
          style={{
            left: `${flareX.toFixed(1)}%`,
            background: `radial-gradient(ellipse at center, ${palette.highlight}44 0%, transparent 70%)`,
          }}
        />
        <div className="cinema-words">
          {words.map((w, idx) => {
            const dist = Math.abs(idx - smoothIdx);
            const focus = Math.exp(-dist * dist * 1.9);
            const blur = dist < 0.35 ? 0 : Math.min(3.2, (dist - 0.35) * 1.4);
            return (
              <span
                key={`${line.startMs}-${idx}`}
                className="cinema-word"
                style={{
                  color: focus > 0.65 ? '#ffffff' : palette.secondaryText,
                  opacity: clamp01(0.28 + focus * 0.72).toFixed(3),
                  filter: blur > 0.08 ? `blur(${blur.toFixed(2)}px)` : 'none',
                  transform: `scale(${(0.96 + focus * 0.08).toFixed(3)})`,
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
      </div>
      <div className="cinema-bar bottom">
        <span>KODAK 5219 // 24FPS</span>
        <span style={{ color: palette.highlight }}>● REC</span>
      </div>
    </div>
  );
}

/* 18. KAWAII STICKERS — Chunky die-cut pastel candy vinyl stickers popping on beat */
const STICKER_PALETTES = [
  { bg: '#fda4af', fg: '#4c0519' },
  { bg: '#fde68a', fg: '#451a03' },
  { bg: '#a7f3d0', fg: '#064e3b' },
  { bg: '#bfdbfe', fg: '#172554' },
  { bg: '#ddd6fe', fg: '#2e1065' },
  { bg: '#fbcfe8', fg: '#500724' },
];

/* Overshooting ease — the sticker "slaps" down past its size, then settles. */
function easeOutBack(t) {
  const c = clamp01(t);
  const s = 1.9;
  return 1 + (s + 1) * Math.pow(c - 1, 3) + s * Math.pow(c - 1, 2);
}

function CuteStickersStyle({ line, positionMs }) {
  const words = line.words || [];

  return (
    <div className="stage-cute-stickers">
      {words.map((w, idx) => {
        const since = positionMs - w.startMs;
        const started = since >= 0;
        const env = wordEnvelope(w, positionMs, 60, 360);
        const held = wordEnvelope(w, positionMs, 1, 360);
        const pop = started ? easeOutBack(since / 260) : 0;
        const col = STICKER_PALETTES[(idx + Math.floor(line.startMs / 1000)) % STICKER_PALETTES.length];
        const tilt = idx % 2 === 0 ? -3.2 : 3.2;
        // future 0.88 → slaps past 1.12 → settles to 0.96 as it releases
        const popped = lerp(0.88, 1.12, pop);
        const scale = started ? lerp(0.96, popped, held) : 0.88;
        return (
          <span
            key={`${line.startMs}-${idx}`}
            className={`kawaii-sticker ${started ? 'is-past' : 'is-future'}`}
            style={{
              backgroundColor: started ? col.bg : 'rgba(255,255,255,0.1)',
              color: started ? col.fg : 'rgba(255,255,255,0.35)',
              transform: `rotate(${(tilt * (1 + env * 0.4)).toFixed(2)}deg) scale(${scale.toFixed(3)})`,
            }}
          >
            {/* Charms are out of flow so neighbours never reflow when the active word changes */}
            <span className="sticker-charm is-left" style={{ opacity: env.toFixed(3), transform: `scale(${(0.4 + env * 0.6).toFixed(3)})` }}>✦</span>
            {w.text}
            <span className="sticker-charm is-right" style={{ opacity: env.toFixed(3), transform: `scale(${(0.4 + env * 0.6).toFixed(3)})` }}>♥</span>
          </span>
        );
      })}
    </div>
  );
}

/* 19. BOBA POP — Rising pastel milk-tea bubbles with glossy bouncy word pills */
const BOBA_BUBBLES = Array.from({ length: 16 }, (_, i) => ({
  x: 35 + ((i * 45) % 650),
  y0: (i * 39) % 280,
  r: 7 + (i % 4) * 5,
  speed: 0.025 + (i % 5) * 0.009,
  color: ['#fbcfe8', '#fde68a', '#bae6fd', '#ddd6fe', '#bbf7d0'][i % 5],
}));

function CuteBobaStyle({ line, wordIndex, wordProgress, positionMs, dtSec, lineOpacity, lineRise }) {
  const words = line.words || [];
  const activeIdx = Math.max(0, wordIndex);
  const focusPos = useFrameSpring(activeIdx, dtSec, {
    stiffness: 170,
    damping: 16,
    resetKey: line.startMs,
  });
  const squishX = 1 + Math.sin(clamp01(wordProgress * 3) * Math.PI) * 0.1;
  const squishY = 1 - Math.sin(clamp01(wordProgress * 3) * Math.PI) * 0.07;

  return (
    <div className="stage-cute-boba">
      <svg viewBox="0 0 720 270" className="cute-bg-svg" aria-hidden="true">
        {BOBA_BUBBLES.map((b, i) => {
          const y = 285 - ((b.y0 + positionMs * b.speed) % 305);
          const x = b.x + Math.sin(positionMs * 0.002 + i) * 10;
          return (
            <g key={i} opacity="0.45">
              <circle cx={x.toFixed(1)} cy={y.toFixed(1)} r={b.r} fill={b.color} />
              <circle cx={(x - b.r * 0.32).toFixed(1)} cy={(y - b.r * 0.32).toFixed(1)} r={(b.r * 0.25).toFixed(1)} fill="#ffffff" opacity="0.8" />
            </g>
          );
        })}
      </svg>

      <div
        className="boba-stack-layer"
        style={{
          opacity: lineOpacity.toFixed(3),
          transform: `translate3d(0, ${lineRise.toFixed(2)}px, 0)`,
        }}
      >
        {words.map((w, idx) => {
          const dist = idx - focusPos;
          if (Math.abs(dist) > 1.8) return null;
          const energy = Math.exp(-dist * dist * 2.5);
          const active = Math.abs(dist) < 0.42;
          return (
            <div
              key={`${line.startMs}-${idx}`}
              className={`boba-pill ${active ? 'is-active' : ''}`}
              style={{
                transform: active
                  ? `translate3d(0, ${(dist * 68).toFixed(1)}px, 0) scale(${(1.04 * squishX).toFixed(3)}, ${(1.04 * squishY).toFixed(3)})`
                  : `translate3d(0, ${(dist * 68).toFixed(1)}px, 0) scale(${(0.76 + energy * 0.24).toFixed(3)})`,
                opacity: clamp01(0.16 + energy * 0.86).toFixed(3),
              }}
            >
              {w.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 20. SLEEPY MOON — Gently swaying smiling crescent moon & hanging paper stars */
function CuteMoonStyle({ line, wordIndex, positionMs, dtSec, lineOpacity, lineRise }) {
  const words = line.words || [];
  const activeIdx = Math.max(0, wordIndex);
  const focusPos = useFrameSpring(activeIdx, dtSec, {
    stiffness: 135,
    damping: 20,
    resetKey: line.startMs,
  });
  const sway = Math.sin(positionMs * 0.0014) * 5.5;
  const starSway = Math.cos(positionMs * 0.0017) * 6;

  return (
    <div className="stage-cute-moon">
      <svg viewBox="0 0 680 280" className="cute-bg-svg" aria-hidden="true">
        <g transform={`translate(118 0) rotate(${sway.toFixed(2)})`}>
          <line x1="0" y1="0" x2="0" y2="62" stroke="#fde68a" strokeWidth="1.4" opacity="0.55" />
          <g transform="translate(0 92)">
            <path d="M12 -28 A30 30 0 1 0 12 28 A22 22 0 1 1 12 -28 Z" fill="#fde68a" opacity="0.92" />
            <path d="M-12 0 Q-8 4 -4 0" fill="none" stroke="#78350f" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="-14" cy="5" r="2.6" fill="#fda4af" opacity="0.85" />
          </g>
        </g>

        <g transform={`translate(565 0) rotate(${starSway.toFixed(2)})`}>
          <line x1="0" y1="0" x2="0" y2="54" stroke="#fbcfe8" strokeWidth="1.2" opacity="0.5" />
          <path d="M0 50 L3.5 58 L12 59 L5.5 65 L7.5 73 L0 68.5 L-7.5 73 L-5.5 65 L-12 59 L-3.5 58 Z" fill="#fbcfe8" opacity="0.88" />
        </g>
        <g transform={`translate(612 0) rotate(${(-sway * 1.1).toFixed(2)})`}>
          <line x1="0" y1="0" x2="0" y2="92" stroke="#bae6fd" strokeWidth="1.2" opacity="0.45" />
          <path d="M0 88 L2.8 94.5 L9.5 95 L4.5 99.5 L6 106 L0 102.5 L-6 106 L-4.5 99.5 L-9.5 95 L-2.8 94.5 Z" fill="#bae6fd" opacity="0.85" />
        </g>
      </svg>

      <div
        className="portal-lyric-layer"
        style={{
          opacity: lineOpacity.toFixed(3),
          transform: `translate3d(0, ${lineRise.toFixed(2)}px, 0)`,
        }}
      >
        {words.map((w, idx) => {
          const dist = idx - focusPos;
          if (Math.abs(dist) > 1.8) return null;
          const energy = Math.exp(-dist * dist * 2.3);
          const active = Math.abs(dist) < 0.42;
          return (
            <div
              key={`${line.startMs}-${idx}`}
              className="moon-word"
              style={{
                transform: `translate3d(0, ${(dist * 58).toFixed(1)}px, 0) scale(${(0.74 + energy * 0.38).toFixed(3)})`,
                opacity: clamp01(0.14 + energy * 0.88).toFixed(3),
                color: active ? '#fef3c7' : '#ddd6fe',
                textShadow: active ? '0 0 26px rgba(253, 230, 138, 0.75)' : 'none',
              }}
            >
              {w.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ===== ACTION & COMIC ===== */

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/* 21. SPEED RAMP — Slow-motion title slam: real-time hit, then slow-mo creep */
const RAMP_SPEED_LINES = Array.from({ length: 30 }, (_, i) => ({
  angle: (i / 30) * Math.PI * 2 + ((i * 7) % 5) * 0.04,
  reach: 0.62 + ((i * 3) % 5) * 0.08,
  width: 1 + (i % 3) * 0.8,
}));

/* Speed-ramp curve: 86% of the travel in the first 110ms, the rest creeps over 1.4s. */
function rampProgress(since) {
  if (since <= 0) return 0;
  if (since < 110) return 0.86 * (1 - Math.pow(1 - since / 110, 4));
  return 0.86 + 0.14 * clamp01((since - 110) / 1400);
}

function heroFontSize(text) {
  return Math.min(88, 600 / Math.max(1, text.length * 0.62));
}

function ActionRampStyle({ line, wordIndex, positionMs, palette, reducedMotion }) {
  const words = line.words || [];
  const cur = wordIndex >= 0 ? words[wordIndex] : null;
  const prev = wordIndex > 0 ? words[wordIndex - 1] : null;
  const since = cur ? positionMs - cur.startMs : 1e9;

  const p = cur ? rampProgress(since) : 0;
  const slam = clamp01(p / 0.86); // real-time hit
  const creep = clamp01((p - 0.86) / 0.14); // slow-mo push-in
  const impact = cur ? Math.exp(-since / 70) : 0;

  const shake = reducedMotion || !cur ? 0 : Math.exp(-since / 90) * 9;
  const seed = wordIndex * 2.7 + (line.startMs % 13);
  const shakeX = Math.sin(since * 0.09 + seed) * shake;
  const shakeY = Math.cos(since * 0.13 + seed * 1.7) * shake * 0.6;

  const heroScale = lerp(2.8, 1, slam) + creep * 0.07;
  const heroX = lerp(170, 0, slam);
  const heroRot = lerp(-9, -3, slam) - creep * 1.2;
  const trail = 1 - slam;
  const shadows = ['4px 4px 0 #07080b'];
  if (trail > 0.02) {
    for (let k = 1; k <= 3; k++) {
      shadows.push(`${(k * 14 * trail).toFixed(1)}px 0 ${fadeColor(palette.highlight, (0.55 - k * 0.14) * trail)}`);
    }
  }
  const plate = cur ? easeOutCubic(since / 120) : 0;

  // The previous word gets knocked out of frame as the new one lands.
  const out = prev && cur ? easeOutCubic(since / 200) : 1;

  const speed = !cur || since < 110 ? 1 : lerp(1, 0.2, clamp01((since - 110) / 120));
  const spin = positionMs * 0.00008;
  const r1Base = lerp(150, 60, impact);

  return (
    <div className="stage-action-ramp" style={{ '--ramp-accent': palette.highlight }}>
      <svg viewBox="0 0 720 300" className="ramp-speedlines" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {RAMP_SPEED_LINES.map((l, i) => {
          const a = l.angle + spin;
          const r1 = r1Base * l.reach;
          const r2 = r1 + 300 * l.reach;
          return (
            <line
              key={i}
              x1={(360 + Math.cos(a) * r1).toFixed(1)}
              y1={(150 + Math.sin(a) * r1 * 0.62).toFixed(1)}
              x2={(360 + Math.cos(a) * r2).toFixed(1)}
              y2={(150 + Math.sin(a) * r2 * 0.62).toFixed(1)}
              stroke={i % 5 === 0 ? palette.highlight : '#f8fafc'}
              strokeWidth={l.width.toFixed(1)}
              strokeLinecap="round"
              opacity={(0.07 + impact * 0.5).toFixed(3)}
            />
          );
        })}
      </svg>
      <div className="ramp-flash" style={{ opacity: (impact * 0.42).toFixed(3) }} />

      <div className="ramp-camera" style={{ transform: `translate3d(${shakeX.toFixed(2)}px, ${shakeY.toFixed(2)}px, 0)` }}>
        <div className="ramp-trail">
          {words.slice(0, Math.max(0, wordIndex)).map((w, idx) => {
            const appear = easeOutCubic((positionMs - words[idx + 1].startMs) / 220);
            return (
              <span
                key={`${line.startMs}-${idx}`}
                className="ramp-trail-word"
                style={{ opacity: appear.toFixed(3), transform: `translate3d(0, ${lerp(8, 0, appear).toFixed(1)}px, 0)` }}
              >
                {idx > 0 && <span className="ramp-trail-sep">/ </span>}
                {w.text}
              </span>
            );
          })}
        </div>

        <div className="ramp-hero-zone">
          {prev && out < 1 && (
            <div
              key={`out-${line.startMs}-${wordIndex - 1}`}
              className="ramp-hero"
              style={{
                opacity: Math.pow(1 - out, 1.5).toFixed(3),
                transform: `translate3d(${(-out * 240).toFixed(1)}px, 0, 0) scale(${(1.07 + out * 0.6).toFixed(3)}) rotate(${(-4.2 - out * 6).toFixed(2)}deg)`,
                filter: `blur(${(out * 5).toFixed(2)}px)`,
              }}
            >
              <span className="ramp-plate" style={{ transform: 'skewX(-14deg)' }} />
              <span className="ramp-hero-text" style={{ fontSize: `${heroFontSize(prev.text).toFixed(1)}px` }}>
                {prev.text}
              </span>
            </div>
          )}
          {cur && (
            <div
              key={`hero-${line.startMs}-${wordIndex}`}
              className="ramp-hero"
              style={{
                transform: `translate3d(${heroX.toFixed(1)}px, 0, 0) scale(${heroScale.toFixed(3)}) rotate(${heroRot.toFixed(2)}deg)`,
              }}
            >
              <span className="ramp-plate" style={{ transform: `skewX(-14deg) scaleX(${plate.toFixed(3)})` }} />
              <span
                className="ramp-hero-text"
                style={{ fontSize: `${heroFontSize(cur.text).toFixed(1)}px`, textShadow: shadows.join(', ') }}
              >
                {cur.text}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="ramp-hud">
        <span>HIT {String(Math.max(0, wordIndex + 1)).padStart(2, '0')}</span>
        <span style={{ color: speed < 0.99 ? palette.highlight : undefined }}>SPEED {speed.toFixed(2)}x</span>
      </div>
    </div>
  );
}

/* 22. SLASH CUT — Comic panel where every word gets sliced along a diagonal as it's sung */
const SLASH_BURST = Array.from({ length: 28 }, (_, i) => {
  const r = i % 2 ? 31 : 50;
  const a = (i / 28) * Math.PI * 2;
  return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
}).join(' ');

function ActionSlashStyle({ line, lineIndex, wordIndex, positionMs, palette, reducedMotion }) {
  const words = line.words || [];
  const cur = wordIndex >= 0 ? words[wordIndex] : null;
  const curSince = cur ? positionMs - cur.startMs : 1e9;
  const nudge = reducedMotion || !cur ? 0 : Math.exp(-curSince / 80) * 5;

  return (
    <div className="stage-action-slash" style={{ '--slash-accent': palette.highlight }}>
      <div
        className="slash-panel"
        style={{ transform: `skewX(-4deg) translate3d(${nudge.toFixed(2)}px, ${(-nudge * 0.45).toFixed(2)}px, 0)` }}
      >
        <div className="slash-caption">LINE {String(lineIndex + 1).padStart(2, '0')}</div>
        <div className="slash-words">
          {words.map((w, idx) => {
            const since = positionMs - w.startMs;
            const started = since >= 0;
            const env = wordEnvelope(w, positionMs, 50, 280);
            const enter = started ? easeOutCubic(since / 110) : 0;
            const streakT = started ? clamp01(since / 150) : 0;
            // Halves part once the streak has passed, stay split while sung, rejoin on release.
            const sep = 7 * env * easeOutCubic(clamp01((since - 70) / 90));
            const scale = started ? lerp(1.3, 1, enter) + env * 0.04 : 1;
            const topColor = started ? mixColor('#ffffff', palette.lyricText, env) : 'transparent';
            const botColor = started ? mixColor(palette.highlight, palette.lyricText, env) : 'transparent';
            const burstScale = started ? easeOutBack(since / 220) * (0.6 + 0.4 * env) : 0;

            return (
              <span
                key={`${line.startMs}-${idx}`}
                className="slash-word"
                style={{
                  transform: `scale(${scale.toFixed(3)})`,
                  opacity: (started ? lerp(0.8, 1, env) : 1).toFixed(3),
                }}
              >
                {env > 0.01 && (
                  <svg
                    className="slash-burst"
                    viewBox="-50 -50 100 100"
                    aria-hidden="true"
                    style={{
                      opacity: (env * 0.9).toFixed(3),
                      transform: `translate(-50%, -50%) rotate(${(idx * 23 + since * 0.02).toFixed(1)}deg) scale(${burstScale.toFixed(3)})`,
                    }}
                  >
                    <polygon points={SLASH_BURST} fill={fadeColor(palette.highlight, 0.28)} stroke={palette.highlight} strokeWidth="1.5" />
                  </svg>
                )}
                <span
                  className={`slash-half is-top ${started ? '' : 'is-future'}`}
                  style={{ color: topColor, transform: `translate3d(${sep.toFixed(2)}px, ${(-sep * 0.35).toFixed(2)}px, 0)` }}
                >
                  {w.text}
                </span>
                <span
                  className={`slash-half is-bottom ${started ? '' : 'is-future'}`}
                  aria-hidden="true"
                  style={{ color: botColor, transform: `translate3d(${(-sep).toFixed(2)}px, ${(sep * 0.35).toFixed(2)}px, 0)` }}
                >
                  {w.text}
                </span>
                {started && streakT < 1 && (
                  <span
                    className="slash-streak"
                    style={{
                      opacity: (1 - streakT * streakT).toFixed(3),
                      transform: `translateX(${lerp(-110, 110, easeOutCubic(streakT)).toFixed(1)}%) rotate(-13deg)`,
                    }}
                  />
                )}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ===== MOVIE GENRES ===== */

/* Deterministic per-frame noise: same input, same value — film effects stay stable across re-renders. */
function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/* 23. NOIR BLINDS — A heavy desk lamp drifts across the line through venetian-blind slats */
const NOIR_RAIN = Array.from({ length: 42 }, (_, i) => ({
  x: (i * 53) % 780,
  speed: 0.5 + (i % 5) * 0.12,
  len: 14 + (i % 4) * 7,
  offset: (i * 0.137) % 1,
}));

function MovieNoirStyle({ line, wordIndex, positionMs, dtSec, palette }) {
  const words = line.words || [];
  const litRef = useRef(null);
  const centersRef = useRef([]);

  // Word centres only change when the line does; measure once per line, not per frame.
  useLayoutEffect(() => {
    const root = litRef.current;
    if (!root) return;
    centersRef.current = [...root.querySelectorAll('.noir-word')].map((el) => ({
      x: el.offsetLeft + el.offsetWidth / 2,
      y: el.offsetTop + el.offsetHeight / 2,
    }));
  }, [line.startMs, words.length]);

  const centers = centersRef.current;
  const target = centers[Math.max(0, Math.min(centers.length - 1, wordIndex))] || { x: 360, y: 60 };
  // Low stiffness: the light has weight — it glides between words (and across lines) instead of jumping.
  const sx = useFrameSpring(target.x, dtSec, { stiffness: 60, damping: 13 });
  const sy = useFrameSpring(target.y, dtSec, { stiffness: 60, damping: 13 });
  const rx = 150 + Math.sin(positionMs * 0.002) * 10;
  const ry = 92 + Math.cos(positionMs * 0.0017) * 6;
  const blindShift = (positionMs * 0.006) % 60;
  const flicker = 0.9 + hash01(Math.floor(positionMs / 70)) * 0.1;

  const litMask = `repeating-linear-gradient(-28deg, #000 0px, #000 16px, rgba(0,0,0,0.16) 16px, rgba(0,0,0,0.16) 30px), radial-gradient(ellipse ${rx.toFixed(0)}px ${ry.toFixed(0)}px at ${sx.toFixed(1)}px ${sy.toFixed(1)}px, #000 30%, transparent 100%)`;
  const maskPos = `${blindShift.toFixed(1)}px 0px, 0px 0px`;

  const renderWords = (lit) =>
    words.map((w, idx) => {
      const started = positionMs >= w.startMs;
      const env = wordEnvelope(w, positionMs, 90, 500);
      const color = lit
        ? started
          ? mixColor(palette.highlight, '#f4efe3', env * 0.8)
          : '#837d71'
        : started
          ? '#6b665c'
          : '#34322d';
      return (
        <span key={`${line.startMs}-${idx}`} className="noir-word" style={{ color }}>
          {w.text}
        </span>
      );
    });

  return (
    <div className="stage-noir">
      <div className="noir-slats" style={{ backgroundPosition: `${blindShift.toFixed(1)}px 0` }} />
      <svg viewBox="0 0 780 300" className="noir-rain" preserveAspectRatio="none" aria-hidden="true">
        {NOIR_RAIN.map((r, i) => {
          const y = ((r.offset + positionMs * 0.0011 * r.speed) % 1) * 340 - 30;
          return (
            <line
              key={i}
              x1={r.x}
              y1={y.toFixed(1)}
              x2={(r.x - r.len * 0.35).toFixed(1)}
              y2={(y + r.len).toFixed(1)}
              stroke="#cfd6e0"
              strokeWidth="1"
              opacity="0.16"
            />
          );
        })}
      </svg>
      <div className="noir-text">
        <div className="noir-words">{renderWords(false)}</div>
        <div
          ref={litRef}
          className="noir-words is-lit"
          aria-hidden="true"
          style={{
            opacity: flicker.toFixed(3),
            WebkitMaskImage: litMask,
            maskImage: litMask,
            WebkitMaskPosition: maskPos,
            maskPosition: maskPos,
            WebkitMaskComposite: 'source-in',
            maskComposite: 'intersect',
          }}
        >
          {renderWords(true)}
        </div>
      </div>
      <div
        className="film-grain"
        style={{ backgroundPosition: `${(hash01(Math.floor(positionMs / 42)) * 160).toFixed(0)}px ${(hash01(Math.floor(positionMs / 42) + 9) * 160).toFixed(0)}px` }}
      />
      <div className="noir-vignette" />
    </div>
  );
}

/* 24. SILENT INTERTITLE — Hand-set title card at 18fps: iris in/out, gate weave, flicker, scratches */
function MovieSilentStyle({ lines, lineIndex, positionMs, reducedMotion }) {
  const line = lines[lineIndex];
  const words = line.words || [];
  const nextLine = lines[lineIndex + 1];
  let exitAt = line.endMs || line.startMs + 3000;
  if (nextLine) exitAt = Math.min(exitAt, nextLine.startMs - 110);

  // Iris opens on the line, closes before the next one — the card's own transition.
  const openT = easeOutCubic((positionMs - (line.startMs - 110)) / 650);
  const closeT = easeOutCubic((exitAt - positionMs) / 420);
  const iris = Math.max(0, Math.min(openT, closeT));

  const ff = Math.floor(positionMs / 55.6); // 18fps projector cadence for the film artefacts
  const weave = reducedMotion ? 0 : 1;
  const weaveX = (hash01(ff) - 0.5) * 2.4 * weave;
  const weaveY = (hash01(ff + 91) - 0.5) * 3.2 * weave;
  const flicker = 0.08 + hash01(ff + 7) * 0.12;

  const scratches = [0, 1, 2]
    .map((k) => ({ k, on: hash01(ff * 3 + k) > 0.62, x: hash01(ff * 5 + k) * 100, o: 0.25 + hash01(ff * 7 + k) * 0.4 }))
    .filter((s) => s.on);
  const dust = [0, 1, 2, 3, 4]
    .map((k) => ({ k, on: hash01(ff * 11 + k) > 0.55, x: hash01(ff * 13 + k) * 100, y: hash01(ff * 17 + k) * 100, r: 1 + hash01(ff * 19 + k) * 2.5 }))
    .filter((d) => d.on);

  return (
    <div className="stage-silent">
      <div
        className="silent-card"
        style={{
          clipPath: `circle(${(iris * 78).toFixed(2)}% at 50% 50%)`,
          transform: `translate3d(${weaveX.toFixed(2)}px, ${weaveY.toFixed(2)}px, 0)`,
        }}
      >
        <div className="silent-border">
          <span className="silent-corner tl" />
          <span className="silent-corner tr" />
          <span className="silent-corner bl" />
          <span className="silent-corner br" />
        </div>
        <div className="silent-words">
          {words.map((w, idx) => {
            const since = positionMs - w.startMs;
            const started = since >= 0;
            const settle = started ? easeOutCubic(since / 420) : 0;
            return (
              <span
                key={`${line.startMs}-${idx}`}
                className="silent-word"
                style={{
                  opacity: (started ? lerp(0.45, 1, settle) : 0.2).toFixed(3),
                  // ink bleeding into the card, then settling sharp
                  textShadow: started && settle < 0.99 ? `0 0 ${(7 * (1 - settle)).toFixed(1)}px rgba(239, 230, 207, 0.7)` : 'none',
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
        <div className="silent-flourish">
          <span className="silent-diamond" />
          <span className="silent-rule" />
          <span className="silent-diamond" />
        </div>
        {scratches.map((s) => (
          <span key={`s${s.k}`} className="silent-scratch" style={{ left: `${s.x.toFixed(1)}%`, opacity: s.o.toFixed(2) }} />
        ))}
        {dust.map((d) => (
          <span
            key={`d${d.k}`}
            className="silent-dust"
            style={{ left: `${d.x.toFixed(1)}%`, top: `${d.y.toFixed(1)}%`, width: `${d.r.toFixed(1)}px`, height: `${d.r.toFixed(1)}px` }}
          />
        ))}
        <div
          className="film-grain"
          style={{ backgroundPosition: `${(hash01(ff + 3) * 160).toFixed(0)}px ${(hash01(ff + 5) * 160).toFixed(0)}px` }}
        />
        <div className="silent-flicker" style={{ opacity: flicker.toFixed(3) }} />
      </div>
    </div>
  );
}

/* 25. FOUND FOOTAGE — Camcorder viewfinder on worn tape: tracking band, chroma bleed, glitch hits */
function MovieVhsStyle({ line, positionMs, lineOpacity, lineRise, reducedMotion }) {
  const words = line.words || [];
  const ff = Math.floor(positionMs / 33);

  // Occasional tracking error: some 900ms windows open with a 180ms tear.
  const glitch = hash01(Math.floor(positionMs / 900)) > 0.8 && positionMs % 900 < 180;
  const jitterX = reducedMotion ? 0 : (hash01(ff) - 0.5) * (glitch ? 12 : 0.8);
  const bandTop = ((positionMs * 0.018) % 130) - 15;
  const recOn = Math.floor(positionMs / 600) % 2 === 0;
  const totalSec = Math.floor(positionMs / 1000);
  const tc = `${String(Math.floor(totalSec / 3600)).padStart(1, '0')}:${String(Math.floor(totalSec / 60) % 60).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
  const dateLabel = useMemo(() => {
    const d = new Date();
    return `${d.toLocaleString('en-US', { month: 'short' }).toUpperCase()} ${String(d.getDate()).padStart(2, '0')} ${d.getFullYear()}`;
  }, []);

  return (
    <div className="stage-vhs">
      <div className="vhs-frame" style={{ transform: `translate3d(${jitterX.toFixed(2)}px, 0, 0)` }}>
        <div
          className="vhs-words"
          style={{ opacity: lineOpacity.toFixed(3), transform: `translate3d(0, ${lineRise.toFixed(2)}px, 0)` }}
        >
          {words.map((w, idx) => {
            const started = positionMs >= w.startMs;
            const env = wordEnvelope(w, positionMs, 40, 360);
            const hit = started ? wordHit(w, positionMs, 5) : 0;
            const split = 1.2 + hit * 7 * env;
            const shove = reducedMotion ? 0 : (hash01(ff + idx * 13) - 0.5) * hit * 16;
            return (
              <span
                key={`${line.startMs}-${idx}`}
                className="vhs-word"
                style={{
                  opacity: (started ? lerp(0.6, 1, env) : 0.12).toFixed(3),
                  textShadow: `${split.toFixed(1)}px 0 rgba(255, 40, 90, 0.75), ${(-split).toFixed(1)}px 0 rgba(40, 220, 255, 0.75)`,
                  transform: `translate3d(${shove.toFixed(1)}px, 0, 0) skewX(${(-hit * 9 * env).toFixed(2)}deg)`,
                }}
              >
                {w.text}
              </span>
            );
          })}
        </div>
      </div>
      <div className="vhs-band" style={{ top: `${bandTop.toFixed(1)}%`, height: glitch ? '24%' : '9%' }} />
      <div className="vhs-scanlines" />
      <div
        className="film-grain vhs-noise"
        style={{
          opacity: glitch ? 0.4 : 0.14,
          backgroundPosition: `${(hash01(ff) * 160).toFixed(0)}px ${(hash01(ff + 3) * 160).toFixed(0)}px`,
        }}
      />
      <div className="vhs-osd">
        <span className="vhs-corner tl" />
        <span className="vhs-corner tr" />
        <span className="vhs-corner bl" />
        <span className="vhs-corner br" />
        <span className="vhs-rec">
          <span className="vhs-rec-dot" style={{ opacity: recOn ? 1 : 0 }} />
          REC
        </span>
        <span className="vhs-mode">
          SP <span className="vhs-battery" />
        </span>
        <span className="vhs-tc">{tc}</span>
        <span className="vhs-date">{dateLabel}</span>
      </div>
    </div>
  );
}

/* 26. SPY DOSSIER — Redaction bars peel off each word as it is sung; the page gets stamped */
function MovieDossierStyle({ line, lineIndex, positionMs, lineOpacity, lineRise, palette, trackArtist, reducedMotion }) {
  const words = line.words || [];
  const last = words[words.length - 1];
  const stampSince = last ? positionMs - last.startMs : -1;
  const stampT = stampSince >= 0 ? easeOutCubic(stampSince / 160) : 0;
  const jolt = !reducedMotion && stampSince > 160 ? Math.exp(-(stampSince - 160) / 70) * 3 : 0;
  const fileNo = `${String(lineIndex + 1).padStart(3, '0')}-${(line.startMs % 46655).toString(36).toUpperCase().padStart(3, '0')}`;
  const stampColor = mixColor('#b4232a', palette.highlight, 0.75);

  return (
    <div className="stage-dossier">
      <div className="dossier-paper" style={{ transform: `rotate(-1.2deg) translate3d(0, ${jolt.toFixed(2)}px, 0)` }}>
        <svg className="dossier-clip" viewBox="0 0 26 70" aria-hidden="true">
          <path
            d="M8 62 V14 a5 5 0 0 1 10 0 V54 a8 8 0 0 1 -16 0 V20"
            fill="none"
            stroke="#9aa3ad"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
        <div className="dossier-head">
          <span>FILE NO. {fileNo}</span>
          <span>SUBJECT: {(trackArtist || 'UNKNOWN').toUpperCase()}</span>
        </div>
        <div className="dossier-rule" />
        <div
          className="dossier-words"
          style={{ opacity: lineOpacity.toFixed(3), transform: `translate3d(0, ${lineRise.toFixed(2)}px, 0)` }}
        >
          {words.map((w, idx) => {
            const since = positionMs - w.startMs;
            const started = since >= 0;
            const reveal = started ? easeOutCubic(since / 140) : 0;
            const env = wordEnvelope(w, positionMs, 60, 420);
            const swipe = started ? easeOutCubic(since / 200) : 0;
            return (
              <span key={`${line.startMs}-${idx}`} className="dossier-word">
                {env > 0.01 && (
                  <span
                    className="dossier-marker"
                    style={{ backgroundColor: fadeColor(palette.highlight, 0.5 * env), transform: `scaleX(${swipe.toFixed(3)})` }}
                  />
                )}
                <span className="dossier-text" style={{ color: started ? '#1c1a16' : 'transparent' }}>
                  {w.text}
                </span>
                {reveal < 1 && <span className="dossier-bar" style={{ transform: `scaleX(${(1 - reveal).toFixed(3)})` }} />}
              </span>
            );
          })}
        </div>
        <div className="dossier-foot">PAGE {lineIndex + 1} · EYES ONLY</div>
        {stampSince >= 0 && (
          <div
            className="dossier-stamp"
            style={{
              color: stampColor,
              borderColor: stampColor,
              opacity: (Math.min(1, stampSince / 60) * 0.85).toFixed(3),
              transform: `rotate(-12deg) scale(${lerp(2.4, 1, stampT).toFixed(3)})`,
            }}
          >
            DECLASSIFIED
          </div>
        )}
      </div>
    </div>
  );
}

/* 27. FLOW — Scrolling lyric sheet: key words big, filler words small, the sung word glows */
const FLOW_SMALL_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'so', 'if', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of',
  'on', 'onto', 'to', 'up', 'with', 'is', 'are', 'was', 'were', 'be', 'been', 'am', 'i', "i'm", 'im',
  'me', 'my', 'you', "you're", 'your', 'he', "he's", 'she', "she's", 'it', "it's", 'its', 'we', 'us',
  'our', 'they', 'them', 'their', 'this', 'that', 'there', 'then', 'than', 'do', 'just', 'like', 'all',
  'oh', 'ooh', 'ah', 'yeah', 'uh', 'woo', 'la', 'na', 'got', 'get', 'can', 'will', 'not', 'no', 'when',
  'till', 'til', 'until', 'under', 'over', 'through', 'across', 'about', 'around', 'out', 'down', 'off',
  'are', 'has', 'have', 'had', 'what', 'who', 'how', 'where', 'why', 'every',
]);

function flowIsSmall(text) {
  const raw = (text || '').trim();
  if (raw.startsWith('(')) return true;
  const bare = raw.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
  if (!bare) return true;
  return FLOW_SMALL_WORDS.has(bare) || bare.length <= 2;
}

const FLOW_DUST = Array.from({ length: 46 }, (_, i) => ({
  x: hash01(i + 1) * 100,
  y: hash01(i + 101) * 100,
  r: 0.8 + hash01(i + 201) * 1.8,
  speed: 0.6 + hash01(i + 301) * 1.4,
  phase: hash01(i + 401) * Math.PI * 2,
  alpha: 0.18 + hash01(i + 501) * 0.5,
}));

/* Beat punch from a word onset: fast hit, springy overshoot, softer rebound below zero. */
function flowPunch(since) {
  if (since < 0) return 0;
  if (since < 45) return easeOutCubic(since / 45);
  const t = since - 45;
  const v = Math.exp(-t / 170) * Math.cos(t / 62);
  return v < 0 ? v * 0.45 : v;
}

/* How hard the line is hitting right now: the latest sung word, content words hit harder. */
function flowKick(words, positionMs) {
  for (let i = words.length - 1; i >= 0; i--) {
    const since = positionMs - words[i].startMs;
    if (since >= 0) {
      const weight = flowIsSmall(words[i].text) ? 0.5 : 1;
      return { kick: Math.exp(-since / 150) * weight, beat: i };
    }
  }
  return { kick: 0, beat: -1 };
}

/*
 * Drifting dust, drawn on one canvas in a layout effect each frame instead of 46 React SVG nodes,
 * so it costs a few draw calls and never makes the browser re-lay out or diff the scene.
 */
function FlowDust({ positionMs, color, reducedMotion, kick = 0 }) {
  const canvasRef = useRef(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas && canvas.getContext('2d');
    const { w, h, dpr } = sizeRef.current;
    if (!ctx || !w || !h) return;
    const t = reducedMotion ? 0 : positionMs / 1000;
    const k = reducedMotion ? 0 : kick;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;
    for (let i = 0; i < FLOW_DUST.length; i++) {
      const p = FLOW_DUST[i];
      const y = ((((p.y - t * p.speed * 2.2) % 100) + 100) % 100) / 100 * h;
      const x = (p.x + Math.sin(t * 0.4 + p.phase) * 1.6) / 100 * w;
      const twinkle = 0.55 + 0.45 * Math.sin(t * 1.3 + p.phase * 3);
      ctx.globalAlpha = Math.min(1, p.alpha * twinkle * (1 + k * 1.2));
      ctx.beginPath();
      ctx.ellipse(x, y, (p.r * 0.12 * (1 + k * 0.9)) / 100 * w, (p.r * 0.2 * (1 + k * 0.9)) / 100 * h, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });

  return <canvas ref={canvasRef} className="flow-dust" aria-hidden="true" />;
}

function flowClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function flowTimecode(ms) {
  const t = Math.max(0, ms);
  const m = Math.floor(t / 60000);
  const sec = Math.floor((t % 60000) / 1000);
  const frames = Math.floor((t % 1000) / (1000 / 30));
  return [m, sec, frames].map((n) => String(n).padStart(2, '0')).join(':');
}

function flowClean(text) {
  return (text || '').replace(/^[("'¿¡]+|[)"',.;:!?]+$/g, '');
}

/* Pick the phrase the moment card shows: three words around the keyword, the rest as a caption. */
function buildFlowMoment(line, k, label) {
  const words = line.words || [];
  const endsClause = (w) => /[,;:.!?]["')]*$/.test(w.text || '');
  // Grow two words each way without crossing a comma, then shave filler words off the ends.
  let start = k;
  let end = k;
  while (start > 0 && k - start < 2 && !endsClause(words[start - 1])) start--;
  while (end < words.length - 1 && end - k < 2 && !endsClause(words[end])) end++;
  while (start < k && flowIsSmall(words[start].text)) start++;
  while (end > k && flowIsSmall(words[end].text)) end--;
  if (end - start > 3) start = Math.max(start, end - 3);
  const big = words.slice(start, end + 1);
  const after = words.slice(end + 1);
  const rest = after.length ? after : words.slice(0, start);
  return {
    key: `${line.startMs}-${k}`,
    label,
    keyword: words[k] ? flowClean(words[k].text).toLowerCase() : '',
    iconWord: words[k] ? words[k].text : '',
    big: big.map((w) => flowClean(w.text)).filter(Boolean).join(' '),
    sub: rest.map((w) => flowClean(w.text)).filter(Boolean).join(' ').toLowerCase(),
    atMs: words[k] ? words[k].startMs : line.startMs,
  };
}

function FlowNote({ color, size, weight = 1.6 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d="M9 18V6l10-2v12" stroke={color} strokeWidth={weight} fill="none" strokeLinejoin="round" />
      <circle cx="6.5" cy="18" r="2.5" stroke={color} strokeWidth={weight} fill="none" />
      <circle cx="16.5" cy="16" r="2.5" stroke={color} strokeWidth={weight} fill="none" />
    </svg>
  );
}

function FlowMeter({ positionMs, color, reducedMotion, kick = 0 }) {
  const t = reducedMotion ? 0 : positionMs / 1000;
  return (
    <span className="flow-meter" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => {
        const idle = 0.22 + 0.3 * Math.abs(Math.sin(t * (3.1 + i * 1.7) + i * 1.3));
        const h = Math.min(1, idle + kick * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.3 + t * 7))));
        return <span key={i} style={{ backgroundColor: color, transform: `scaleY(${h.toFixed(3)})` }} />;
      })}
    </span>
  );
}

const FLOW_PANEL_H = 462;
const FLOW_PANEL_W = 320;
// The panel (progress, timecode, meter) redraws at 30fps; the lyrics keep the full frame rate.
const FLOW_PANEL_FRAME_MS = 1000 / 30;
const FLOW_LINE_SMALL = 28;
const FLOW_LINE_BIG = 60;

function FlowPanel({ line, positionMs, palette, trackTitle, trackArtist, trackArtwork, trackDurationMs, reducedMotion, kick = 0, themeEmoji }) {
  const words = line.words || [];
  let matchIdx = -1;
  let matchLabel = null;
  for (let i = 0; i < words.length; i++) {
    if (words[i].startMs > positionMs) break;
    const label = wordIconLabel(words[i].text);
    if (label) {
      matchIdx = i;
      matchLabel = label;
    }
  }

  // Hold the last topic between lines so the card doesn't blink empty.
  const lastMoment = useRef(null);
  let moment;
  if (matchIdx >= 0) {
    moment = buildFlowMoment(line, matchIdx, matchLabel);
    lastMoment.current = moment;
  } else if (lastMoment.current) {
    moment = lastMoment.current;
  } else {
    moment = { ...buildFlowMoment(line, 0, 'Lyric'), iconWord: '', keyword: 'now' };
  }

  const fresh = moment.iconWord ? Math.exp(-Math.max(0, positionMs - moment.atMs) / 1600) : 0;
  const duration = trackDurationMs > 0 ? trackDurationMs : 0;
  const pos = duration ? Math.min(duration, Math.max(0, positionMs)) : Math.max(0, positionMs);
  const progress = duration ? pos / duration : 0;
  const metaLine = [trackArtist, trackTitle].filter(Boolean).join(' · ');

  // Full size whenever it fits; in a short window, zoom (re-laid out, stays sharp) to fit the height.
  const panelRef = useRef(null);
  useLayoutEffect(() => {
    const el = panelRef.current;
    const host = el && el.parentElement;
    if (!host) return undefined;
    const fitPanel = () => {
      const byHeight = (host.clientHeight - 20) / FLOW_PANEL_H;
      const byWidth = (host.clientWidth * 0.36) / FLOW_PANEL_W;
      const z = Math.max(0.5, Math.min(1.35, byHeight, byWidth));
      el.style.zoom = Math.abs(z - 1) < 0.001 ? '' : z.toFixed(4);
    };
    fitPanel();
    const ro = new ResizeObserver(fitPanel);
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  return (
    <aside className="flow-panel" ref={panelRef}>
      <div className="flow-card flow-cover">
        {trackArtwork ? (
          <img className="flow-cover-img" src={trackArtwork} alt="" />
        ) : (
          <div
            className="flow-cover-fallback"
            style={{
              background: `radial-gradient(circle at 30% 25%, ${fadeColor(palette.highlight, 0.55)}, transparent 60%), linear-gradient(135deg, ${fadeColor(palette.secondaryText, 0.35)}, #0a0f1a)`,
            }}
          >
            <FlowNote color={palette.lyricText} size={60} />
          </div>
        )}
        <span className="flow-chip">
          <FlowNote color="currentColor" size={12} weight={2.4} />
          Now playing
        </span>
        <div className="flow-cover-foot">
          <span className="flow-cover-meta">{metaLine}</span>
          <span className="flow-tnum">{flowTimecode(pos)}</span>
        </div>
      </div>

      <div className="flow-card flow-track">
        <div className="flow-track-head">
          <div className="flow-track-names">
            <div className="flow-track-title" style={{ color: palette.lyricText }}>
              {trackTitle || 'Unknown track'}
            </div>
            <div className="flow-track-artist" style={{ color: palette.secondaryText }}>
              {trackArtist}
            </div>
          </div>
          <FlowMeter positionMs={positionMs} color={palette.highlight} reducedMotion={reducedMotion} kick={kick} />
        </div>
        <div className="flow-progress">
          <span className="flow-tnum">{flowClock(pos)}</span>
          <div className="flow-bar">
            <div className="flow-bar-fill" style={{ transform: `scaleX(${progress.toFixed(4)})` }} />
            <div className="flow-bar-knob" style={{ left: `${(progress * 100).toFixed(2)}%` }} />
          </div>
          <span className="flow-tnum">{duration ? `-${flowClock(duration - pos)}` : ''}</span>
        </div>
      </div>

      <div
        className="flow-card flow-moment"
        style={{
          borderColor: mixColor(palette.highlight, 'rgba(255, 255, 255, 0.12)', 0.35 + fresh * 0.65),
          boxShadow: `0 0 ${Math.round(8 + fresh * 26)}px ${fadeColor(palette.highlight, 0.12 + fresh * 0.3)}`,
        }}
      >
        <div className="flow-moment-head">
          <span className="flow-moment-label" style={{ color: palette.lyricText }}>
            <span className="flow-moment-dot" style={{ backgroundColor: palette.highlight }} />
            {moment.label}
          </span>
          <span className="flow-moment-tag" style={{ color: palette.secondaryText }}>
            {moment.keyword}
          </span>
        </div>
        <div className="flow-stripe" style={{ '--flow-hl': palette.highlight }} />
        <div key={moment.key} className="flow-moment-body">
          <div className="flow-sticker">
            {moment.iconWord &&
            flowWordTheme(moment.iconWord) &&
            ((themeEmoji || {})[flowWordTheme(moment.iconWord).id] || 'bkc') !== 'off' ? (
              <FlowThemeEmoji
                themeId={flowWordTheme(moment.iconWord).id}
                choice={(themeEmoji || {})[flowWordTheme(moment.iconWord).id] || 'bkc'}
                size={40}
              />
            ) : moment.iconWord ? (
              <WordIcon word={moment.iconWord} color="#0b1220" size={36} />
            ) : (
              <FlowNote color="#0b1220" size={36} weight={1.8} />
            )}
          </div>
          <div className="flow-moment-text">
            <div
              className="flow-moment-big"
              style={{
                color: palette.highlight,
                textShadow: `0 0 ${Math.round(10 + fresh * 16)}px ${fadeColor(palette.highlight, 0.35 + fresh * 0.35)}`,
              }}
            >
              {moment.big}
            </div>
            {moment.sub && (
              <div className="flow-moment-sub" style={{ color: palette.secondaryText }}>
                {moment.sub}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

/*
 * Key-word text styles. Each line gets one (two on long lines) on its longest plain words; the
 * style is picked from the line itself, so it's stable and varies from line to line. Anything
 * that changes a word's width (italic serif, spaced caps, box padding) is applied from the start
 * so the line never reflows when the word is sung; colours and effects switch on when it's sung.
 */
const FLOW_EMPHASIS_TYPES = ['outline', 'italic', 'extrude', 'marker', 'boxed', 'glitch', 'spaced', 'chrome'];

function flowEmphasis(words, lineKey) {
  const cands = [];
  words.forEach((w, i) => {
    const bare = (w.text || '').replace(/[^\p{L}\p{N}]/gu, '');
    if (bare.length >= 5 && !flowIsSmall(w.text) && !flowWordTheme(w.text) && !wordIconLabel(w.text)) {
      cands.push([i, bare.length]);
    }
  });
  cands.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const n = FLOW_EMPHASIS_TYPES.length;
  const start = Math.floor(hash01(lineKey * 0.001 + 0.37) * n);
  const out = new Map();
  cands.slice(0, words.length >= 7 ? 2 : 1).forEach(([i], j) => {
    out.set(i, FLOW_EMPHASIS_TYPES[(start + j * 3) % n]);
  });
  return out;
}

/* The sung word: karaoke wipe with a hot leading edge, a glint, a ghost echo and a spark burst. */
const FLOW_SPARKS = 9;

function FlowFxWord({ text, small, fx, transform, palette, reducedMotion, emph }) {
  const { since, env, fill, sheen, seed, theme } = fx;
  const ahead = fadeColor(palette.secondaryText, 0.75);
  const edge = fill * 100;
  const themed = theme
    ? renderFlowTheme(theme, { since, env, seed, small, base: palette.highlight, reducedMotion, colorEnv: 1 })
    : null;
  let layers;
  if (themed) {
    // Theme colors underneath, the unsung part masked dim on top, with a white-hot wipe edge.
    const hotA = edge < 100 ? 0.75 * env : 0;
    const mask = `linear-gradient(90deg, transparent 0%, transparent ${Math.max(0, edge - 12).toFixed(1)}%, rgba(255, 255, 255, ${hotA.toFixed(3)}) ${edge.toFixed(1)}%, ${ahead} ${Math.min(100, edge + 6).toFixed(1)}%, ${ahead} 100%)`;
    layers = [mask, themed.fill];
  } else {
    const done = palette.highlight;
    const hot = mixColor('#ffffff', done, 0.55 * env);
    layers = [
      `linear-gradient(90deg, ${done} 0%, ${done} ${Math.max(0, edge - 14).toFixed(1)}%, ${hot} ${edge.toFixed(1)}%, ${ahead} ${Math.min(100, edge + 6).toFixed(1)}%, ${ahead} 100%)`,
    ];
  }
  if (sheen >= 0 && sheen <= 1 && !emph) {
    const s = -25 + sheen * 150;
    layers.unshift(
      `linear-gradient(105deg, transparent ${(s - 14).toFixed(1)}%, rgba(255, 255, 255, 0.95) ${s.toFixed(1)}%, transparent ${(s + 14).toFixed(1)}%)`
    );
  }
  const flash = Math.exp(-since / 240);
  const glowBase = theme ? theme.glow : palette.highlight;
  // Themed words keep a soft glow in their own color after the effect settles.
  const glowA = Math.min(1, Math.max(theme ? 0.4 : 0, 0.55 * env) + 0.35 * flash);

  const echoT = since / 460;
  const sparkT = since / 560;

  return (
    <span
      className={`flow-word flow-fx ${small ? 'is-small' : ''}`}
      style={{
        transform: themed && themed.motion ? `${transform || ''} ${themed.motion}` : transform,
      }}
    >
      <span className="flow-fx-glow" aria-hidden="true" style={{ color: glowBase, opacity: glowA.toFixed(3) }}>
        {text}
      </span>
      {themed && themed.back.length > 0 && (
        <span className="fxt-layer" aria-hidden="true">
          {themed.back}
        </span>
      )}
      {!reducedMotion && echoT < 1 && (
        <span
          className="flow-fx-echo"
          aria-hidden="true"
          style={{
            color: glowBase,
            opacity: (0.6 * (1 - echoT) * (1 - echoT)).toFixed(3),
            transform: `scale(${(1 + easeOutCubic(echoT) * 0.55).toFixed(3)})`,
          }}
        >
          {text}
        </span>
      )}
      <span className="flow-fx-fill" style={{ backgroundImage: layers.join(', ') }}>
        {text}
      </span>
      {themed && themed.front.length > 0 && (
        <span className="fxt-layer" aria-hidden="true">
          {themed.front}
        </span>
      )}
      {!themed && !reducedMotion && sparkT < 1 && (
        <span className="flow-fx-sparks" aria-hidden="true">
          {Array.from({ length: FLOW_SPARKS }, (_, i) => {
            const angle = (i / FLOW_SPARKS) * Math.PI * 2 + hash01(seed + i) * 0.7;
            const reach = (small ? 26 : 40) + hash01(seed + i * 3.1) * 34;
            const d = easeOutCubic(sparkT) * reach;
            const size = 3 + hash01(seed + i * 5.7) * 4;
            return (
              <span
                key={i}
                style={{
                  width: `${size.toFixed(1)}px`,
                  height: `${size.toFixed(1)}px`,
                  backgroundColor: i % 3 === 0 ? '#ffffff' : palette.highlight,
                  boxShadow: `0 0 8px ${palette.highlight}`,
                  opacity: ((1 - sparkT) * (1 - sparkT)).toFixed(3),
                  transform: `translate3d(${(Math.cos(angle) * d * 1.6).toFixed(1)}px, ${(Math.sin(angle) * d).toFixed(1)}px, 0) scale(${(1 - sparkT * 0.6).toFixed(3)})`,
                }}
              />
            );
          })}
        </span>
      )}
    </span>
  );
}

/*
 * One lyric line. Memoised: the lines before and after the sung one get a fixed position
 * (+/-Infinity), so they don't re-render at all while the song plays; only the sung line does.
 */
const FlowLine = React.memo(function FlowLine({ ln, dist, positionMs, palette, reducedMotion, themeEmoji, registerLine }) {
  const isActive = dist === 0;
  // Stable ref: an inline ref would be detached and re-attached on every render of the sung line,
  // dropping its cached height and forcing a layout each frame.
  const lineRef = useCallback((el) => registerLine(ln.startMs, el), [ln.startMs, registerLine]);
  const emojiChoice = (themeId) => (themeEmoji && themeEmoji[themeId]) || 'bkc';
  const words = ln.words && ln.words.length ? ln.words : [{ text: ln.text, startMs: ln.startMs, endMs: ln.endMs }];
  const emphMap = flowEmphasis(words, ln.startMs);
  // One badge per line, on the latest sung word that has a theme (our emoji) or an icon.
  // A themed word (gets our emoji) wins over an icon-only word.
  let badgeIdx = -1;
  if (dist <= 0) {
    let iconIdx = -1;
    for (let k = 0; k < words.length && words[k].startMs <= positionMs; k++) {
      const th = flowWordTheme(words[k].text);
      if (th) {
        if (emojiChoice(th.id) !== 'off') badgeIdx = k;
      } else if (wordIconLabel(words[k].text)) iconIdx = k;
    }
    if (badgeIdx < 0) badgeIdx = iconIdx;
  }
  const blur = dist === 0 || dist === 1 ? 0 : 1;
  const opacity = dist === 0 ? 1 : dist === -1 ? 0.34 : dist === 1 ? 0.55 : 0;
  return (
    <div
      ref={lineRef}
      data-line-key={ln.startMs}
      className={`flow-line ${isActive ? 'is-active' : ''}`}
      style={{
        opacity,
        filter: blur > 0 ? `blur(${blur}px)` : 'none',
      }}
    >
      {words.map((w, wi) => {
        const small = flowIsSmall(w.text);
        const emph = emphMap.get(wi) || null;
        const emphSung = Boolean(emph) && dist <= 0 && positionMs >= w.startMs;
        let sticker = null;
        if (wi === badgeIdx) {
          const badgeTheme = flowWordTheme(w.text);
          const pop = isActive && !reducedMotion ? easeOutBack(clamp01((positionMs - w.startMs) / 340)) : 1;
          const wobble = isActive && !reducedMotion ? Math.sin((positionMs - w.startMs) / 90) * 10 * Math.exp(-(positionMs - w.startMs) / 260) : 0;
          sticker = (
            <span
              className={`flow-badge ${badgeTheme ? 'is-emoji' : 'is-icon'} ${badgeTheme && emojiChoice(badgeTheme.id) !== 'bkc' ? 'is-char' : ''}`}
              aria-hidden="true"
              style={{ transform: `rotate(${(-10 + wobble).toFixed(2)}deg) scale(${Math.max(0, pop).toFixed(3)})` }}
            >
              {badgeTheme ? (
                <FlowThemeEmoji themeId={badgeTheme.id} choice={emojiChoice(badgeTheme.id)} size={64} fill />
              ) : (
                <WordIcon word={w.text} color="#0b1220" size={24} />
              )}
            </span>
          );
        }
        let color = palette.secondaryText;
        let shadow = 'none';
        let transform;
        let fx = null;
        if (isActive) {
          const since = positionMs - w.startMs;
          const env = wordEnvelope(w, positionMs, 60, 380);
          const sung = since >= 0;
          // Sung words stay lit in the highlight color; the rest of the line waits in grey.
          const base = sung ? palette.highlight : fadeColor(palette.lyricText, 0.42);
          color = mixColor(palette.highlight, base, env);
          const theme = flowWordTheme(w.text);
          // Themed words linger a little longer so the fire, rain etc. can play out.
          const fxEnv = theme ? wordEnvelope(w, positionMs, 60, 900) : env;
          // Themed words stay on the effect word for the rest of the line, so they keep their look.
          if (sung && (fxEnv > 0.01 || theme)) {
            const dur = Math.max(140, (w.endMs || w.startMs) - w.startMs);
            fx = {
              theme,
              since,
              env: fxEnv,
              fill: clamp01(since / (dur * 0.85)),
              sheen: reducedMotion ? -1 : since / 420,
              seed: ln.startMs * 0.001 + wi * 7.3,
            };
          }
          const punch = flowPunch(since);
          const flash = sung ? Math.exp(-since / 220) : 0;
          if (env > 0.02) {
            shadow = `0 0 ${Math.round(10 + env * 18 + flash * 26)}px ${fadeColor(palette.highlight, Math.min(1, 0.5 * env + 0.4 * flash))}`;
          } else if (sung) {
            shadow = `0 0 16px ${fadeColor(palette.highlight, 0.35)}`;
          }
          if (!reducedMotion) {
            const strength = small ? 1.25 : 1;
            // Wind-up: the next word dips just before it lands.
            const windup = !sung && since > -220 ? Math.sin(((since + 220) / 220) * Math.PI) * 0.5 : 0;
            const ty = -punch * 11 * strength + windup * 4;
            const sc = 1 + punch * 0.2 * strength;
            const squash = 1 - Math.max(0, -punch) * 0.12;
            const rot = punch * (wi % 2 === 0 ? -3.5 : 3.5);
            if (Math.abs(punch) > 0.002 || windup > 0.002) {
              transform = `translate3d(0, ${ty.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${(sc / squash).toFixed(4)}, ${(sc * squash).toFixed(4)})`;
            }
          }
        } else if (dist < 0) {
          color = palette.lyricText;
        }
        const pastTheme = dist < 0 ? flowWordTheme(w.text) : null;
        const wordEl = fx ? (
          <FlowFxWord
            text={w.text}
            small={small}
            fx={fx}
            transform={transform}
            palette={palette}
            reducedMotion={reducedMotion}
            emph={emphSung ? emph : null}
          />
        ) : pastTheme && !emph ? (
          <span
            className={`flow-word is-themed ${small ? 'is-small' : ''}`}
            style={{
              backgroundImage: flowThemeFill(pastTheme, palette.lyricText),
              transform: pastTheme.id === 'speed' ? 'skewX(-10deg)' : undefined,
            }}
          >
            {w.text}
          </span>
        ) : (
          <span
            className={`flow-word ${small ? 'is-small' : ''}`}
            style={{
              color,
              textShadow: shadow,
              transform,
            }}
          >
            {w.text}
          </span>
        );
        const slotKey = `${ln.startMs}-${wi}`;
        // Ship's landing: each word waits low, small and faint, lands as it is sung, and is held
        // forward while it lasts. The next line already waits in that state, so nothing jumps when
        // it becomes the sung line. Transforms and opacity only, on the slot, so it adds to the
        // word's own punch. Lines already sung (dist < 0) are fully landed and get no style.
        let slotStyle;
        if (!reducedMotion && dist >= 0) {
          const since = positionMs - w.startMs;
          const dur = Math.max(180, (w.endMs || w.startMs) - w.startMs);
          const reveal = easeOutCubic((since + 90) / 260);
          const energy =
            since < -60 ? 0 : since <= dur ? easeOutCubic((since + 60) / 180) : Math.max(0, 1 - (since - dur) / 340);
          if (reveal < 0.999 || energy > 0.001) {
            // Ship pushes the sung word toward the viewer in 3D; here that depth is a scale, so the
            // text stays flat and sharp inside the already-tilted sheet.
            const sc = lerp(0.92, 1, reveal) * (1 + energy * 0.12);
            const ty = lerp(14, 0, reveal) - energy * 4;
            slotStyle = {
              opacity: lerp(0.3, 1, reveal).toFixed(3),
              transform: `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`,
            };
          }
        }
        return (
          <span
            key={slotKey}
            className={`flow-slot ${emph ? `emph-${emph}` : ''} ${emphSung ? 'is-sung' : ''}`}
            style={slotStyle}
          >
            {wordEl}
            {sticker}
          </span>
        );
      })}
    </div>
  );
});

const FlowPanelMemo = React.memo(FlowPanel);

function FlowStyle({ lines, lineIndex, positionMs, palette, reducedMotion, scaleFactor, trackTitle, trackArtist, trackArtwork, trackDurationMs, themeEmoji }) {
  // One line is shown on each side of the sung line. One more is kept at each end, fully
  // transparent, so lines fade in and out instead of popping when the window moves.
  const before = 2;
  const after = 2;
  const from = Math.max(0, lineIndex - before);
  const to = Math.min(lines.length - 1, lineIndex + after);
  const windowLines = lines.slice(from, to + 1);

  const anchorRef = useRef(null);
  const lineEls = useRef(new Map());
  // Line heights only change when their text or size changes; a ResizeObserver keeps them, so the
  // per-frame motion never has to force a layout just to measure.
  const heightsRef = useRef(new Map());
  const roRef = useRef(null);
  if (!roRef.current && typeof ResizeObserver !== 'undefined') {
    roRef.current = new ResizeObserver((entries) => {
      for (const e of entries) {
        const key = Number(e.target.dataset.lineKey);
        heightsRef.current.set(key, e.target.offsetHeight);
      }
    });
  }
  const registerLine = useCallback((key, el) => {
    const prev = lineEls.current.get(key);
    if (el) {
      if (prev !== el) {
        if (prev && roRef.current) roRef.current.unobserve(prev);
        lineEls.current.set(key, el);
        if (roRef.current) roRef.current.observe(el);
      }
    } else if (prev) {
      if (roRef.current) roRef.current.unobserve(prev);
      lineEls.current.delete(key);
      heightsRef.current.delete(key);
    }
  }, []);
  useEffect(() => () => roRef.current && roRef.current.disconnect(), []);
  const activeKey = lines[lineIndex].startMs;
  const firstKey = windowLines[0].startMs;

  // One frame loop drives the line sizes and the scroll together, both on springs, so a line
  // change is a single continuous motion: the new line grows while the sheet glides up.
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const motion = useRef({ y: null, off: 0, v: 0, lastKey: null, scales: new Map(), tops: new Map(), firstKey: null, last: 0 });

  /*
   * Line changes run on transforms only. Every line is laid out once at the full sung size and
   * never re-wraps; lines that aren't being sung are shown smaller with scale(), and the lines are
   * stacked by math from their measured heights. So a line change never forces a re-layout:
   * the new line scales up, the old one scales down and the sheet glides, all on springs.
   */
  const stepMotion = (dtSec) => {
    const m = motion.current;
    const key = activeKeyRef.current;
    const reduce = reducedRef.current;
    const small = FLOW_LINE_SMALL / FLOW_LINE_BIG;

    // 1. Scale springs (small <-> 1).
    const order = [];
    lineEls.current.forEach((el, k) => order.push([k, el]));
    order.sort((a, b) => a[0] - b[0]);
    for (const [k] of order) {
      const target = k === key ? 1 : small;
      let st = m.scales.get(k);
      if (!st) {
        st = { s: target, v: 0 };
        m.scales.set(k, st);
      }
      if (reduce || dtSec <= 0) {
        if (reduce) {
          st.s = target;
          st.v = 0;
        }
      } else {
        let remaining = dtSec;
        while (remaining > 1e-6) {
          const dt = Math.min(0.004, remaining);
          remaining -= dt;
          st.v += ((target - st.s) * 150 - st.v * 24.5) * dt;
          st.s += st.v * dt;
        }
        if (Math.abs(target - st.s) < 0.0005 && Math.abs(st.v) < 0.005) {
          st.s = target;
          st.v = 0;
        }
      }
    }
    m.scales.forEach((_, k) => {
      if (!lineEls.current.has(k)) m.scales.delete(k);
    });

    // 2. Stack the lines by their visual (scaled) heights.
    const tops = new Map();
    let y = 0;
    for (const [k, el] of order) {
      tops.set(k, y);
      let hgt = heightsRef.current.get(k);
      if (hgt === undefined) {
        hgt = el.offsetHeight;
        heightsRef.current.set(k, hgt);
      }
      y += hgt * m.scales.get(k).s;
    }
    m.tops = tops;

    // 3. Scroll: the sung line is pinned; only the switch itself becomes a gliding offset.
    const target = tops.get(key) ?? 0;
    if (m.y === null || reduce) {
      m.off = 0;
      m.v = 0;
    } else if (m.lastKey !== key) {
      m.off = m.y - target;
      m.v = 0;
    } else if (dtSec > 0) {
      let remaining = dtSec;
      while (remaining > 1e-6) {
        const dt = Math.min(0.004, remaining);
        remaining -= dt;
        m.v += (-m.off * 110 - m.v * 21) * dt;
        m.off += m.v * dt;
      }
      if (Math.abs(m.off) < 0.05 && Math.abs(m.v) < 0.05) {
        m.off = 0;
        m.v = 0;
      }
    }
    m.lastKey = key;
    m.y = target + m.off;

    // 4. Write transforms.
    for (const [k, el] of order) {
      const ty = tops.get(k) - m.y;
      const tf = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${m.scales.get(k).s.toFixed(4)})`;
      if (el.__flowTf !== tf) {
        el.style.transform = tf;
        el.__flowTf = tf;
      }
    }
  };

  // A line leaving the top of the window moves every stacked position at once; take that out of
  // the scroll before paint. Declared before the commit effect below so it runs first.
  useLayoutEffect(() => {
    const m = motion.current;
    if (m.firstKey !== null && m.firstKey !== firstKey && m.y !== null) {
      const oldTop = m.tops.get(firstKey);
      if (oldTop !== undefined) m.y -= oldTop;
      else m.y = null;
    }
    m.firstKey = firstKey;
  }, [firstKey]);

  // After every React commit, re-place the lines against the new DOM before it paints, so a new
  // line or sticker never shows for a frame in the wrong place. Springs only advance in the loop.
  useLayoutEffect(() => {
    stepMotion(0);
  });

  useEffect(() => {
    let raf = 0;
    const m = motion.current;
    m.last = performance.now();
    const tick = (now) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - m.last) / 1000));
      m.last = now;
      stepMotion(dtSec);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const activeWords = lines[lineIndex].words || [];
  const { kick } = flowKick(activeWords, positionMs);
  const motionKick = reducedMotion ? 0 : kick;

  // The Ship drift: the whole sheet tilts and sways slowly in 3D, paced by the song so it
  // holds still when playback pauses. The anchor has no height (its lines are absolutely
  // placed), so it pivots on the sung line itself and that line never drifts out of view.
  let driftTf;
  if (!reducedMotion) {
    const t = positionMs * 0.00075;
    const rx = 7.5 + Math.sin(t * 0.85) * 4.2;
    const ry = -4.5 + Math.cos(t * 0.65) * 6.2;
    const tz = Math.sin(t * 0.48) * 14;
    driftTf = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translate3d(0, 0, ${tz.toFixed(1)}px)`;
  }

  return (
    <div
      className="stage-flow"
      style={{ '--hl': palette.highlight, '--hl-deep': mixColor(palette.highlight, '#05070c', 0.5) }}
    >
      <FlowDust positionMs={positionMs} color={palette.lyricText} reducedMotion={reducedMotion} kick={kick} />
      {(
        <FlowPanelMemo
          line={lines[lineIndex]}
          positionMs={Math.floor(positionMs / FLOW_PANEL_FRAME_MS) * FLOW_PANEL_FRAME_MS}
          palette={palette}
          trackTitle={trackTitle}
          trackArtist={trackArtist}
          trackArtwork={trackArtwork}
          trackDurationMs={trackDurationMs}
          reducedMotion={reducedMotion}
          kick={Math.round(kick * 20) / 20}
          themeEmoji={themeEmoji}
        />
      )}
      <div className="flow-lyrics">
      <div
        className="flow-bass"
        style={{
          background: `radial-gradient(closest-side, ${fadeColor(palette.highlight, 0.32)}, transparent)`,
          opacity: (0.15 + kick * 0.6).toFixed(3),
          transform: `translate(-50%, -50%) scale(${(0.85 + motionKick * 0.35).toFixed(3)})`,
        }}
      />
      <div className="flow-viewport">
        <div className="flow-anchor" ref={anchorRef} style={driftTf ? { transform: driftTf } : undefined}>
          <div className="flow-sheet">
            {windowLines.map((ln, i) => {
              const dist = from + i - lineIndex;
              return (
                <FlowLine
                  key={ln.startMs}
                  ln={ln}
                  dist={dist}
                  positionMs={dist === 0 ? positionMs : dist < 0 ? Infinity : -Infinity}
                  palette={palette}
                  reducedMotion={reducedMotion}
                  themeEmoji={themeEmoji}
                  registerLine={registerLine}
                />
              );
            })}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

export default function LyricStage({
  styleId,
  lines,
  clockSource,
  fontScale = 100,
  fontFamily = 'Segoe UI Variable',
  palette,
  trackTitle,
  trackArtist,
  trackArtwork = null,
  trackDurationMs = 0,
  themeEmoji = null,
  emptyLabel = 'Play a song in Spotify, Apple Music or a browser, or turn on the demo',
}) {
  const { positionMs, dtSec, frameId } = useSmoothClock(clockSource);
  const reducedMotion = usePrefersReducedMotion();
  const { lineIndex, line, wordIndex, wordProgress, lineOpacity, lineRise } = getActiveState(
    lines,
    positionMs
  );

  const scaleFactor = (fontScale || 100) / 100;
  const stageStyle = {
    fontFamily: getFontCss(fontFamily),
    '--lyric-scale': scaleFactor,
  };

  if (!line) {
    // Lyrics exist but we're in an intro or gap: stay quiet instead of telling people to play a song.
    if (lines && lines.length > 0) {
      return <div className="lyric-stage" style={stageStyle} />;
    }
    return (
      <div className="lyric-stage lyric-stage-empty" style={stageStyle}>
        <div className="empty-pulse-dot" style={{ backgroundColor: palette.highlight }} />
        <p className="empty-text">{emptyLabel}</p>
      </div>
    );
  }

  const isNativeCard = styleId.startsWith('native-');
  const isPersistentFrame =
    styleId === 'art-vinyl' ||
    styleId === 'cute-boba' ||
    styleId === 'cute-moon' ||
    styleId === 'movie-silent' ||
    styleId === 'movie-vhs' ||
    styleId === 'movie-dossier' ||
    styleId === 'flow';

  const isFlow = styleId === 'flow';
  const envelopeStyle = isNativeCard
    ? { zoom: scaleFactor }
    : isFlow
      ? { position: 'relative', height: '100%' }
      : isPersistentFrame
      ? { transform: `scale(${scaleFactor}) translateZ(0)` }
      : {
          opacity: lineOpacity.toFixed(3),
          transform: `scale(${scaleFactor}) translate3d(0, ${lineRise.toFixed(2)}px, 0)`,
        };

  return (
    <FrameContext.Provider value={frameId}>
    <div className="lyric-stage" style={stageStyle}>
      <div
        className={`lyric-stage-scaler ${isNativeCard || isFlow ? 'is-crisp-native' : ''}`}
        style={envelopeStyle}
      >
        {styleId === 'ship' && <ShipStyle line={line} positionMs={positionMs} palette={palette} />}
        {styleId === 'fisheye' && (
          <FisheyeStyle line={line} wordIndex={wordIndex} dtSec={dtSec} palette={palette} withIcons={false} />
        )}
        {styleId === 'visual' && (
          <VisualStyle line={line} wordIndex={wordIndex} dtSec={dtSec} palette={palette} />
        )}
        {styleId === 'fisheye-visual' && (
          <FisheyeStyle line={line} wordIndex={wordIndex} dtSec={dtSec} palette={palette} withIcons={true} />
        )}
        {styleId === 'codestyle' && (
          <CodestyleStyle
            lines={lines}
            lineIndex={lineIndex}
            wordIndex={wordIndex}
            wordProgress={wordProgress}
            palette={palette}
            withIcons={false}
          />
        )}
        {styleId === 'codestyle-visual' && (
          <CodestyleStyle
            lines={lines}
            lineIndex={lineIndex}
            wordIndex={wordIndex}
            wordProgress={wordProgress}
            palette={palette}
            withIcons={true}
          />
        )}
        {styleId === 'branches' && (
          <BranchesStyle line={line} wordIndex={wordIndex} wordProgress={wordProgress} dtSec={dtSec} palette={palette} />
        )}
        {styleId === 'constellation' && (
          <ConstellationStyle
            line={line}
            wordIndex={wordIndex}
            wordProgress={wordProgress}
            positionMs={positionMs}
            dtSec={dtSec}
            palette={palette}
          />
        )}
        {styleId === 'native-messages' && (
          <NativeMessagesStyle lines={lines} lineIndex={lineIndex} wordIndex={wordIndex} trackArtist={trackArtist} />
        )}
        {styleId === 'native-notifications' && (
          <NativeNotificationsStyle lines={lines} lineIndex={lineIndex} wordIndex={wordIndex} trackTitle={trackTitle} />
        )}
        {styleId === 'scifi-hologram' && (
          <ScifiHologramStyle line={line} wordIndex={wordIndex} wordProgress={wordProgress} positionMs={positionMs} palette={palette} />
        )}
        {styleId === 'scifi-oscilloscope' && (
          <ScifiOscilloscopeStyle line={line} wordIndex={wordIndex} wordProgress={wordProgress} positionMs={positionMs} dtSec={dtSec} palette={palette} />
        )}
        {styleId === 'scifi-warp' && (
          <ScifiWarpStyle line={line} wordIndex={wordIndex} wordProgress={wordProgress} positionMs={positionMs} palette={palette} />
        )}
        {styleId === 'art-vinyl' && (
          <ArtVinylStyle
            line={line}
            wordIndex={wordIndex}
            positionMs={positionMs}
            dtSec={dtSec}
            lineOpacity={lineOpacity}
            lineRise={lineRise}
            palette={palette}
            trackTitle={trackTitle}
            trackArtist={trackArtist}
          />
        )}
        {styleId === 'art-prism' && (
          <ArtPrismStyle line={line} wordIndex={wordIndex} wordProgress={wordProgress} positionMs={positionMs} palette={palette} />
        )}
        {styleId === 'art-brutalist' && (
          <ArtBrutalistStyle line={line} lineIndex={lineIndex} wordIndex={wordIndex} positionMs={positionMs} palette={palette} />
        )}
        {styleId === 'art-cinema' && (
          <ArtCinemaStyle line={line} wordIndex={wordIndex} positionMs={positionMs} dtSec={dtSec} palette={palette} />
        )}
        {styleId === 'cute-stickers' && (
          <CuteStickersStyle line={line} positionMs={positionMs} />
        )}
        {styleId === 'cute-boba' && (
          <CuteBobaStyle
            line={line}
            wordIndex={wordIndex}
            wordProgress={wordProgress}
            positionMs={positionMs}
            dtSec={dtSec}
            lineOpacity={lineOpacity}
            lineRise={lineRise}
          />
        )}
        {styleId === 'action-ramp' && (
          <ActionRampStyle line={line} wordIndex={wordIndex} positionMs={positionMs} palette={palette} reducedMotion={reducedMotion} />
        )}
        {styleId === 'action-slash' && (
          <ActionSlashStyle line={line} lineIndex={lineIndex} wordIndex={wordIndex} positionMs={positionMs} palette={palette} reducedMotion={reducedMotion} />
        )}
        {styleId === 'movie-noir' && (
          <MovieNoirStyle line={line} wordIndex={wordIndex} positionMs={positionMs} dtSec={dtSec} palette={palette} />
        )}
        {styleId === 'movie-silent' && (
          <MovieSilentStyle lines={lines} lineIndex={lineIndex} positionMs={positionMs} reducedMotion={reducedMotion} />
        )}
        {styleId === 'movie-vhs' && (
          <MovieVhsStyle line={line} positionMs={positionMs} lineOpacity={lineOpacity} lineRise={lineRise} reducedMotion={reducedMotion} />
        )}
        {styleId === 'movie-dossier' && (
          <MovieDossierStyle
            line={line}
            lineIndex={lineIndex}
            positionMs={positionMs}
            lineOpacity={lineOpacity}
            lineRise={lineRise}
            palette={palette}
            trackArtist={trackArtist}
            reducedMotion={reducedMotion}
          />
        )}
        {styleId === 'flow' && (
          <FlowStyle
            lines={lines}
            lineIndex={lineIndex}
            positionMs={positionMs}
            palette={palette}
            reducedMotion={reducedMotion}
            scaleFactor={scaleFactor}
            trackTitle={trackTitle}
            trackArtist={trackArtist}
            trackArtwork={trackArtwork}
            trackDurationMs={trackDurationMs}
            themeEmoji={themeEmoji}
          />
        )}
        {styleId === 'cute-moon' && (
          <CuteMoonStyle
            line={line}
            wordIndex={wordIndex}
            positionMs={positionMs}
            dtSec={dtSec}
            lineOpacity={lineOpacity}
            lineRise={lineRise}
          />
        )}
      </div>
    </div>
    </FrameContext.Provider>
  );
}
