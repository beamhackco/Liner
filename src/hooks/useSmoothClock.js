import { useEffect, useRef, useState } from 'react';
import { DEMO_TRACK } from '../data/stylesCatalog';

/**
 * Ultra-smooth monitor-refresh-rate (60/120/144fps) playback clock with
 * drift-slewing for live GSMTC snapshots (zero backward jumps or micro-stutters).
 */
export function useSmoothClock({ usingDemo, media, timingOffsetMs = 0 }) {
  const [frame, setFrame] = useState({ positionMs: 0, dtSec: 1 / 60, frameId: 0 });
  const frameIdRef = useRef(0);
  const demoOriginRef = useRef(performance.now());
  const smoothPosRef = useRef(0);
  const lastFrameRef = useRef(performance.now());
  const lastTrackKeyRef = useRef('');

  useEffect(() => {
    let rafId = 0;
    // A normal state update: React can coalesce or skip a render when the machine is busy, which
    // keeps the frame rate up. (Forcing a synchronous render every frame made it lag.)
    const commit = (next) => setFrame(next);

    const tick = (now) => {
      // Real time since the last frame drives the song position, so the lyrics never fall behind
      // the music when frames are slow. Springs get a clamped step so they stay stable.
      const realDtMs = Math.min(1000, Math.max(0, now - lastFrameRef.current));
      const dtMs = Math.min(34, Math.max(1, realDtMs));
      const dtSec = dtMs / 1000;
      lastFrameRef.current = now;
      const frameId = ++frameIdRef.current;

      if (usingDemo) {
        const elapsed = (now - demoOriginRef.current) % DEMO_TRACK.durationMs;
        smoothPosRef.current = elapsed;
        commit({ positionMs: elapsed, dtSec, frameId });
      } else {
        const m = media;
        const trackKey = `${m?.artist || ''}|${m?.title || ''}`;
        const isPlaying = m?.playbackStatus === 'Playing';
        const rawDelta = isPlaying ? Math.max(0, Date.now() - (m?.lastUpdatedUnixMs || Date.now())) : 0;
        const targetPos = Math.max(0, (m?.positionMs || 0) + rawDelta + timingOffsetMs);

        if (trackKey !== lastTrackKeyRef.current) {
          lastTrackKeyRef.current = trackKey;
          smoothPosRef.current = targetPos;
        } else if (isPlaying) {
          const predicted = smoothPosRef.current + realDtMs;
          const drift = targetPos - predicted;
          if (Math.abs(drift) > 350) {
            smoothPosRef.current = targetPos;
          } else {
            // Exponential smoothing independent of refresh rate
            const alpha = 1 - Math.exp(-5.5 * Math.min(0.25, realDtMs / 1000));
            smoothPosRef.current = Math.max(0, predicted + drift * alpha);
          }
        } else {
          const alpha = 1 - Math.exp(-12 * Math.min(0.25, realDtMs / 1000));
          smoothPosRef.current += (targetPos - smoothPosRef.current) * alpha;
        }

        commit({ positionMs: smoothPosRef.current, dtSec, frameId });
      }

      rafId = requestAnimationFrame(tick);
    };

    lastFrameRef.current = performance.now();
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [usingDemo, media, timingOffsetMs]);

  return frame;
}

/**
 * Critically/lightly damped spring integrator stepped once per animation frame.
 * Produces zero-discontinuity motion with natural momentum.
 *
 * `frameId` (from useSmoothClock) guards against stepping more than once per
 * frame — StrictMode double-renders and unrelated re-renders (palette, props)
 * would otherwise speed the spring up. Integration uses fixed 4ms substeps so
 * the feel is identical at 60, 120 or 144Hz.
 */
export function useSpringValue(target, dtSec, { stiffness = 170, damping = 22, resetKey, frameId } = {}) {
  const stateRef = useRef({ value: target, velocity: 0, key: resetKey, frameId });
  const s = stateRef.current;

  if (s.key !== resetKey) {
    s.value = target;
    s.velocity = 0;
    s.key = resetKey;
    s.frameId = frameId;
  } else if (frameId === undefined || s.frameId !== frameId) {
    s.frameId = frameId;
    let remaining = Math.min(0.05, Math.max(0.001, dtSec || 0.016));
    while (remaining > 1e-6) {
      const dt = Math.min(0.004, remaining);
      remaining -= dt;
      const accel = (target - s.value) * stiffness - s.velocity * damping;
      s.velocity += accel * dt;
      s.value += s.velocity * dt;
    }
  }

  return s.value;
}
