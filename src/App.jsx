import React, { useEffect, useMemo, useRef, useState } from 'react';
import MainWindow from './components/MainWindow';
import OverlayWindow from './components/OverlayWindow';
import { DEMO_TRACK } from './data/stylesCatalog';
import { extractPaletteFromDataUrl } from './utils/colorExtract';
import { windowMode } from './bridge';

const FALLBACK_STATE = {
  settings: {
    selectedStyle: 'flow',
    pinnedStyles: ['flow', 'visual', 'native-messages', 'codestyle', 'constellation'],
    fontScale: 100,
    fontFamily: 'Segoe UI Variable',
    showWhileUnlocked: false,
    keepScreenAwake: true,
    autoAmbientOnIdle: false,
    idleSeconds: 60,
    enabledDisplays: {},
    windowTheme: 'green',
    matchAlbumCover: false,
    colors: {
      lyricText: '#effbea',
      highlight: '#44ff83',
      secondaryText: '#8fb89a',
    },
    demoMode: false,
    stylesHidden: false,
    themeEmoji: {},
    ambientLight: {
      enabled: false,
      gradientMode: 'two',
      animationMode: 'music',
      speed: 100,
      thickness: 38,
      glow: 82,
      balance: 60,
      overrideColors: false,
      primaryColor: '#36f07a',
      secondaryColor: '#d4a93a',
      showOnDesktop: true,
      showOnLockScreen: true,
    },
  },
  media: {
    connected: false,
    playerName: 'None',
    playbackStatus: 'Stopped',
    title: '',
    artist: '',
    album: '',
    positionMs: 0,
    durationMs: 0,
    lastUpdatedUnixMs: Date.now(),
    thumbnailDataUrl: null,
    detectedPlayers: [],
  },
  lyrics: {
    found: false,
    loading: false,
    source: 'LRCLIB',
    granularity: 'none',
    lines: [],
  },
  timingOffsetMs: 0,
  ambientActive: false,
  displays: [],
};

export default function App() {
  const mode = useMemo(() => windowMode(), []);

  const [state, setState] = useState(FALLBACK_STATE);
  const [albumPalette, setAlbumPalette] = useState(null);

  useEffect(() => {
    if (mode === 'overlay') {
      document.documentElement.classList.add('is-overlay-window');
    }
    const api = window.linerAPI;
    if (!api) return undefined;

    api.getState().then((initial) => {
      if (initial) setState(initial);
    });
    return api.onStateUpdate((next) => {
      if (next) setState(next);
    });
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    const thumb = state.media?.thumbnailDataUrl;
    if (!thumb) {
      setAlbumPalette(null);
      return;
    }
    extractPaletteFromDataUrl(thumb).then((pal) => {
      if (!cancelled) setAlbumPalette(pal);
    });
    return () => {
      cancelled = true;
    };
  }, [state.media?.thumbnailDataUrl]);

  const hasLiveSynced =
    state.media?.connected &&
    state.media?.playbackStatus === 'Playing' &&
    state.lyrics?.found &&
    state.lyrics?.lines?.length > 0;

  // In main window, auto-show demo track when no live synced music is playing
  // so users can immediately preview all 13 styles.
  const usingDemo =
    Boolean(state.settings?.demoMode) || (mode === 'main' && !hasLiveSynced);

  const activeLines = usingDemo ? DEMO_TRACK.lines : state.lyrics?.lines || [];
  const trackTitle = usingDemo ? DEMO_TRACK.title : state.media?.title || '';
  const trackArtist = usingDemo ? DEMO_TRACK.artist : state.media?.artist || '';
  const trackArtwork = usingDemo ? null : state.media?.thumbnailDataUrl || null;
  const trackDurationMs = usingDemo ? DEMO_TRACK.durationMs : state.media?.durationMs || 0;

  const clockSource = useMemo(
    () => ({
      usingDemo,
      media: state.media,
      timingOffsetMs: state.timingOffsetMs || 0,
    }),
    [usingDemo, state.media, state.timingOffsetMs]
  );

  const activePalette = useMemo(() => {
    if (state.settings.matchAlbumCover && albumPalette && !usingDemo) {
      return albumPalette;
    }
    return {
      ...state.settings.colors,
      ambientTint: '#04100a',
    };
  }, [state.settings.matchAlbumCover, state.settings.colors, albumPalette, usingDemo]);

  const rimColors = useMemo(() => {
    const cfg = state.settings.ambientLight || FALLBACK_STATE.settings.ambientLight;
    if (cfg.overrideColors) {
      return {
        primary: cfg.primaryColor || '#36f07a',
        secondary: cfg.secondaryColor || '#d4a93a',
      };
    }
    if (albumPalette && !usingDemo && albumPalette.rimPrimary) {
      return {
        primary: albumPalette.rimPrimary,
        secondary: albumPalette.rimSecondary || albumPalette.highlight || '#d4a93a',
      };
    }
    return {
      primary: cfg.primaryColor || '#36f07a',
      secondary: cfg.secondaryColor || '#d4a93a',
    };
  }, [state.settings.ambientLight, albumPalette, usingDemo]);

  const api = window.linerAPI;
  const handleUpdateSettings = (patch) => {
    if (api) return api.updateSettings(patch);
    // Without Tauri (browser dev preview) keep settings in memory so panels still work.
    setState((prev) => {
      const cur = prev.settings;
      return {
        ...prev,
        settings: {
          ...cur,
          ...patch,
          colors: patch.colors ? { ...cur.colors, ...patch.colors } : cur.colors,
          enabledDisplays: patch.enabledDisplays ? { ...cur.enabledDisplays, ...patch.enabledDisplays } : cur.enabledDisplays,
          themeEmoji: patch.themeEmoji ? { ...(cur.themeEmoji || {}), ...patch.themeEmoji } : cur.themeEmoji,
          ambientLight: patch.ambientLight
            ? { ...(cur.ambientLight || FALLBACK_STATE.settings.ambientLight), ...patch.ambientLight }
            : cur.ambientLight,
        },
      };
    });
    return undefined;
  };
  const handleNudgeTiming = (deltaMs) => api?.nudgeTiming(deltaMs);
  const handleRefreshMedia = () => api?.refreshMedia();
  const handleToggleAmbient = (force) => api?.toggleAmbient(force);
  const handleWindowAction = (action) => api?.windowAction(action);

  if (mode === 'overlay') {
    return (
      <OverlayWindow
        state={state}
        clockSource={clockSource}
        activeLines={activeLines}
        activePalette={activePalette}
        rimColors={rimColors}
        trackTitle={trackTitle}
        trackArtist={trackArtist}
        trackArtwork={trackArtwork}
        trackDurationMs={trackDurationMs}
        usingDemo={usingDemo}
        onToggleAmbient={handleToggleAmbient}
      />
    );
  }

  return (
    <MainWindow
      state={state}
      clockSource={clockSource}
      activeLines={activeLines}
      activePalette={activePalette}
      rimColors={rimColors}
      trackTitle={trackTitle}
      trackArtist={trackArtist}
      trackArtwork={trackArtwork}
      trackDurationMs={trackDurationMs}
      usingDemo={usingDemo}
      onUpdateSettings={handleUpdateSettings}
      onNudgeTiming={handleNudgeTiming}
      onRefreshMedia={handleRefreshMedia}
      onToggleAmbient={handleToggleAmbient}
      onWindowAction={handleWindowAction}
    />
  );
}
