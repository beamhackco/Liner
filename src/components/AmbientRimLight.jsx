import React, { useEffect, useRef } from 'react';

const VERT_SRC = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Plasma rim fragment shader inspired by Lumn's plasmaRim (rounded-rect SDF + angular harmonic plasma + beat bloom)
const FRAG_SRC = `
precision highp float;

uniform vec2 u_size;
uniform float u_time;
uniform float u_phase;
uniform float u_corner;
uniform vec3 u_hotC;
uniform vec3 u_deepC;
uniform float u_balance;
uniform float u_bloom;
uniform float u_thickMul;
uniform float u_energy;
uniform float u_mode; // 0.0 = two colors, 1.0 = one color, 2.0 = spectrum
uniform float u_motion; // 1.0 = animated, 0.0 = static

// Smooth maximum to eliminate 45-degree corner miter creases in interior glow falloff
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / max(k, 0.0001);
  return max(a, b) + h * h * k * 0.25;
}

// Signed distance to a rounded rectangle centered at origin with half-extents b and corner radius r.
// smoothK softens the interior diagonal miter so wide ambient bloom stays pillowy and crease-free.
float sdRoundedBoxSmooth(vec2 p, vec2 b, float r, float smoothK) {
  vec2 q = abs(p) - b + vec2(r);
  float inside = min(smax(q.x, q.y, smoothK), 0.0);
  return inside + length(max(q, 0.0)) - r;
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
  vec2 pos = gl_FragCoord.xy;
  vec2 halfSize = u_size * 0.5;
  vec2 p = pos - halfSize;

  float minDim = min(u_size.x, u_size.y);
  float corner = min(u_corner, minDim * 0.25);

  float baseThick = mix(3.0, minDim * 0.038, clamp(u_thickMul, 0.0, 1.5));
  float bloomSpread = mix(12.0, minDim * 0.16, clamp(u_bloom, 0.0, 1.4));

  // Sharp bezel distance for outer core + miter-free smoothed distance for wide bloom
  float distCore = -sdRoundedBoxSmooth(p, halfSize, corner, max(6.0, baseThick * 1.4));
  float distGlow = -sdRoundedBoxSmooth(p, halfSize, corner, max(18.0, bloomSpread * 0.95));

  // Fast reject interior pixels far from any edge to save fill-rate
  float maxReach = minDim * (0.15 + u_thickMul * 0.15 + u_bloom * 0.18);
  if (distGlow > maxReach * 1.45) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Aspect-normalized perimeter angle (-pi..pi)
  vec2 np = p / max(halfSize, vec2(1.0));
  float angle = atan(np.y, np.x);

  // Coherent clockwise circular orbit around the screen perimeter (top -> right -> bottom -> left)
  float ph = u_phase;
  float tm = u_time;
  float theta = angle + ph;

  // Orbiting primary beam + trailing harmonic traveling together around the 360-deg loop
  float orbitPrimary = 0.5 + 0.5 * cos(theta);
  float orbitSecondary = 0.5 + 0.5 * cos(theta * 2.0 - 0.65);
  float orbitBeam = pow(orbitPrimary, 1.45);

  // Organic liquid ripple riding the circular orbit
  float wave1 = sin(theta * 2.0);
  float wave2 = sin(theta * 3.0 + tm * 0.55);
  float wave3 = cos(theta * 5.0 - tm * 0.4);
  float organic = (0.50 * wave1 + 0.32 * wave2 + 0.18 * wave3) * u_motion;

  // Orbiting thickness & bloom swell so the light visibly travels around the edges
  float orbitThickBoost = mix(1.0, 0.72 + 0.62 * orbitBeam + 0.18 * orbitSecondary, u_motion);
  float orbitBloomBoost = mix(1.0, 0.66 + 0.72 * orbitBeam + 0.18 * orbitSecondary, u_motion);

  float localThick = baseThick * orbitThickBoost * (1.0 + 0.22 * organic + 0.52 * u_energy);
  float localBloom = bloomSpread * orbitBloomBoost * (1.0 + 0.18 * organic + 0.70 * u_energy);

  // Subtle inward displacement so the orbiting crest breathes inward on beats
  float ripple = max(0.0, (0.45 * orbitBeam + 0.55 * (0.5 + 0.5 * organic)) * baseThick * 0.72 * (0.45 + u_energy));
  float dC = max(0.0, distCore - ripple);
  float dG = max(0.0, distGlow - ripple * 1.25);

  // Crisp luminous rim core + wide Gaussian-like exponential ambient spill
  float core = exp(-pow(dC / max(1.5, localThick), 1.65));
  float midGlow = exp(-dG / max(6.0, localBloom * 0.44));
  float wideGlow = exp(-dG / max(14.0, localBloom * 1.18));

  // Perimeter color blend rotating cleanly around the circle
  vec3 rimColor;
  if (u_mode > 1.5) {
    // Spectrum prism spinning clockwise around the bezel
    float hue = fract(theta / 6.2831853);
    rimColor = hsv2rgb(vec3(hue, 0.9, 1.0));
  } else if (u_mode > 0.5) {
    // 1 Color mode: bright primary lobe orbiting around a rich deeper rim
    vec3 deepMono = u_hotC * 0.48 + vec3(0.04, 0.02, 0.08) * (1.0 - u_hotC);
    float monoBlend = mix(0.65, clamp(orbitBeam * 0.85 + core * 0.4, 0.0, 1.0), u_motion);
    rimColor = mix(deepMono, u_hotC * 1.18, monoBlend);
  } else {
    // 2 Colors mode: Primary (hotC) and Secondary (deepC) chasing each other around the circle
    float flow = 0.5 + 0.5 * cos(theta + 0.30 * sin(theta * 2.0));
    float shift = clamp((flow - (1.0 - u_balance)) * 1.65 + 0.5, 0.0, 1.0);
    float blend = smoothstep(0.08, 0.92, shift);
    rimColor = mix(u_deepC, u_hotC, blend);
  }

  // Hot white-tinted incandescent lift on the orbiting crest and beat peaks
  vec3 hotCoreColor = mix(rimColor, vec3(1.0), 0.14 + 0.16 * orbitBeam * u_motion + 0.20 * u_energy);

  float orbitLuminance = mix(1.0, 0.64 + 0.52 * orbitBeam + 0.14 * orbitSecondary, u_motion);
  float glowStrength = mix(0.28, 1.0, clamp(u_bloom, 0.0, 1.0));
  float intensity = (core * (0.95 + 0.35 * u_energy)
                  + midGlow * (0.56 * glowStrength + 0.30 * u_energy)
                  + wideGlow * (0.26 * glowStrength + 0.18 * u_energy)) * orbitLuminance;

  // Smooth fade to zero right before maxReach so there is never a hard clipping seam
  float edgeMask = 1.0 - smoothstep(maxReach * 0.72, maxReach * 1.38, distGlow);
  float alpha = clamp(intensity * edgeMask, 0.0, 0.96);

  vec3 finalColor = mix(rimColor, hotCoreColor, clamp(core * 0.85, 0.0, 1.0));
  // Gentle HDR boost in the bright bezel
  finalColor = clamp(finalColor * (1.05 + 0.25 * core + 0.2 * u_energy), 0.0, 1.0);

  // Premultiplied alpha for clean transparent Electron window compositing
  gl_FragColor = vec4(finalColor * alpha, alpha);
}
`;

function hexToRgb01(hex, fallback = [1, 0.15, 0.2]) {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (full.length !== 6) return fallback;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return fallback;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export default function AmbientRimLight({
  config,
  primaryColor,
  secondaryColor,
  isPlaying = false,
  usingDemo = false,
  cornerRadius = 18,
  className = '',
}) {
  const canvasRef = useRef(null);
  const propsRef = useRef({});
  const audioRef = useRef({
    level: 0,
    bass: 0,
    beatPulse: 0,
    active: false,
    lastFrameAt: 0,
  });

  propsRef.current = {
    config,
    primaryColor,
    secondaryColor,
    isPlaying,
    usingDemo,
    cornerRadius,
  };

  // Subscribe to high-frequency WASAPI loopback audio telemetry without triggering React re-renders
  useEffect(() => {
    const api = window.linerAPI;
    if (!api || !api.onAudioFrame) return undefined;
    return api.onAudioFrame((frame) => {
      if (!frame) return;
      const a = audioRef.current;
      a.level = Number(frame.level) || 0;
      a.bass = Number(frame.bass) || 0;
      a.active = Boolean(frame.active);
      a.lastFrameAt = performance.now();
      if (frame.beat) {
        a.beatPulse = Math.min(1.0, Math.max(a.beatPulse, Number(frame.beatStrength) || 0.75));
      }
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });

    if (!gl) return undefined;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return undefined;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return undefined;
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'a_pos');
    const loc = {
      size: gl.getUniformLocation(program, 'u_size'),
      time: gl.getUniformLocation(program, 'u_time'),
      phase: gl.getUniformLocation(program, 'u_phase'),
      corner: gl.getUniformLocation(program, 'u_corner'),
      hotC: gl.getUniformLocation(program, 'u_hotC'),
      deepC: gl.getUniformLocation(program, 'u_deepC'),
      balance: gl.getUniformLocation(program, 'u_balance'),
      bloom: gl.getUniformLocation(program, 'u_bloom'),
      thickMul: gl.getUniformLocation(program, 'u_thickMul'),
      energy: gl.getUniformLocation(program, 'u_energy'),
      mode: gl.getUniformLocation(program, 'u_mode'),
      motion: gl.getUniformLocation(program, 'u_motion'),
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      // Capped DPR keeps soft ambient glow sharp while minimizing GPU fill-rate on 4K monitors
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      const w = Math.max(2, Math.round(rect.width * dpr));
      const h = Math.max(2, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const curHot = hexToRgb01(propsRef.current.primaryColor, [1, 0.15, 0.2]);
    const curDeep = hexToRgb01(propsRef.current.secondaryColor, [0.12, 0.3, 1]);

    let phase = 0;
    let phaseVel = 0.25;
    let smoothEnergy = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const frameLoop = (now) => {
      rafId = requestAnimationFrame(frameLoop);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const {
        config: cfg = {},
        primaryColor: pHex,
        secondaryColor: sHex,
        isPlaying: playing,
        usingDemo: demo,
        cornerRadius: cRad,
      } = propsRef.current;

      const targetHot = hexToRgb01(pHex, [1, 0.15, 0.2]);
      const targetDeep = hexToRgb01(sHex, [0.12, 0.3, 1]);
      const lerpFactor = Math.min(1, dt * 3.4);
      for (let i = 0; i < 3; i++) {
        curHot[i] += (targetHot[i] - curHot[i]) * lerpFactor;
        curDeep[i] += (targetDeep[i] - curDeep[i]) * lerpFactor;
      }

      const animMode = reducedMotion ? 'static' : cfg.animationMode || 'music';
      const gradMode = cfg.gradientMode || 'two';
      const speedMul = Math.max(0.15, Math.min(3.5, Number(cfg.speed ?? 100) / 100));
      const thickness = Math.max(10, Math.min(100, Number(cfg.thickness ?? 38))) / 100;
      const glow = Math.max(10, Math.min(100, Number(cfg.glow ?? 82))) / 100;
      const balance = Math.max(20, Math.min(80, Number(cfg.balance ?? 60))) / 100;

      // Audio / beat dynamics
      const audio = audioRef.current;
      const hasFreshAudio = audio.active && now - audio.lastFrameAt < 650;
      audio.beatPulse = Math.max(0, audio.beatPulse - dt * 2.85);

      let targetEnergy = 0;
      let targetVel = 0;
      let motionFactor = 1.0;

      if (animMode === 'static') {
        motionFactor = 0.0;
        targetEnergy = 0.0;
        targetVel = 0.0;
      } else if (animMode === 'idle') {
        motionFactor = 1.0;
        targetVel = 1.25 * speedMul; // ~5s per full 360-deg circular sweep at 1.0x
        targetEnergy = 0.12 + 0.08 * Math.sin(now * 0.0016 * speedMul);
      } else {
        // Music Sync: continuous clockwise orbit that accelerates and blooms on beats
        motionFactor = 1.0;
        if (hasFreshAudio) {
          targetEnergy = Math.min(1.0, audio.bass * 0.72 + audio.level * 0.28 + audio.beatPulse * 0.65);
          targetVel = (1.15 + audio.bass * 1.65 + audio.beatPulse * 2.9) * speedMul;
        } else if (demo || playing) {
          // Graceful synthetic beat groove for Demo mode or when WASAPI has no audio stream
          const beatCycle = (now / 1000) * (108 / 60); // 108 BPM
          const beatFrac = beatCycle - Math.floor(beatCycle);
          const synthKick = Math.pow(Math.max(0, 1 - beatFrac * 2.6), 2.2);
          const swell = 0.5 + 0.5 * Math.sin(now * 0.0021);
          targetEnergy = synthKick * 0.68 + swell * 0.16;
          targetVel = (1.35 + synthKick * 2.2) * speedMul;
        } else {
          // Gentle continuous orbit when paused
          targetEnergy = 0.06 + 0.04 * Math.sin(now * 0.0012);
          targetVel = 0.75 * speedMul;
        }
      }

      const energyRate = targetEnergy > smoothEnergy ? 16.0 : 5.2;
      smoothEnergy += (targetEnergy - smoothEnergy) * Math.min(1, dt * energyRate);
      phaseVel += (targetVel - phaseVel) * Math.min(1, dt * 6.5);
      phase = (phase + phaseVel * dt) % (Math.PI * 200);

      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(loc.size, canvas.width, canvas.height);
      gl.uniform1f(loc.time, now * 0.001);
      gl.uniform1f(loc.phase, phase);
      gl.uniform1f(loc.corner, (cRad || 18) * dpr);
      gl.uniform3f(loc.hotC, curHot[0], curHot[1], curHot[2]);
      gl.uniform3f(loc.deepC, curDeep[0], curDeep[1], curDeep[2]);
      gl.uniform1f(loc.balance, balance);
      gl.uniform1f(loc.bloom, glow);
      gl.uniform1f(loc.thickMul, thickness);
      gl.uniform1f(loc.energy, smoothEnergy);
      gl.uniform1f(loc.mode, gradMode === 'spectrum' ? 2.0 : gradMode === 'one' ? 1.0 : 0.0);
      gl.uniform1f(loc.motion, motionFactor);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    rafId = requestAnimationFrame(frameLoop);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      gl.deleteBuffer(posBuf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return <canvas ref={canvasRef} className={`ambient-rim-canvas ${className}`} aria-hidden="true" />;
}
