/*
 * The link between the React UI and Liner's Rust side (what Electron's preload used to be).
 * Exposes window.linerAPI with the same calls the UI already makes. In a plain browser
 * (`npm run dev` without Tauri) there is no linerAPI and the UI runs on its demo track.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/* 'main' for the app window, 'overlay' for the per-monitor lock screen / overlay windows. */
export function windowMode() {
  if (inTauri) {
    return getCurrentWebviewWindow().label === 'main' ? 'main' : 'overlay';
  }
  return new URLSearchParams(window.location.search).get('mode') === 'overlay' ? 'overlay' : 'main';
}

function subscribe(event, callback) {
  let unlisten = null;
  let gone = false;
  listen(event, (e) => callback(e.payload)).then((fn) => {
    if (gone) fn();
    else unlisten = fn;
  });
  return () => {
    gone = true;
    if (unlisten) unlisten();
  };
}

if (inTauri) {
  window.linerAPI = {
    getState: () => invoke('get_state'),
    updateSettings: (patch) => invoke('update_settings', { patch }),
    nudgeTiming: (deltaMs) => invoke('nudge_timing', { deltaMs }),
    refreshMedia: () => invoke('refresh_media'),
    openLyricsFolder: () => invoke('open_lyrics_folder'),
    toggleAmbient: (forceState) =>
      invoke('toggle_ambient', { forceState: typeof forceState === 'boolean' ? forceState : null }),
    windowAction: (action) => invoke('window_action', { action }),
    onStateUpdate: (callback) => subscribe('liner:state', callback),
    onAudioFrame: (callback) => subscribe('liner:audio', callback),
  };
}
