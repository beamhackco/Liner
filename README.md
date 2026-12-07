<img src="brand/logo-512.png" width="96" alt="" />

# Liner

Word-by-word synced lyrics and an ambient lock screen for Windows, rebuilt on Rust with Tauri.

The Rust side does everything Electron's main process and the .NET media helper used to do. It reads the player through Windows media controls, listens to the speakers for the rim light, fetches lyrics and runs the tray, the overlay windows, keep-awake and the shortcuts. The UI is the same React app with all 27 lyric styles, now in Liner green.

## Run

```powershell
npm install
npm run app
```

`npm run app` starts the UI dev server and the Rust app together. To build the standalone app:

```powershell
npm run release
```

The app is `src-tauri\target\release\liner.exe`, and the installer is in `src-tauri\target\release\bundle\nsis\`.

You need Rust (`rustup`), Node.js, and WebView2, which ships with Windows 11. You no longer need .NET.

## What's where

| Part | File |
| --- | --- |
| Windows, tray, shortcuts, commands | `src-tauri/src/lib.rs` |
| Now playing (Windows media controls) | `src-tauri/src/media.rs` |
| Speaker loopback, beats for the rim light | `src-tauri/src/audio.rs` |
| LRC parsing, word timing, LRCLIB, lyrics folder | `src-tauri/src/lyrics.rs` |
| settings.json | `src-tauri/src/settings.rs` |
| Keep-awake, idle time | `src-tauri/src/power.rs` |
| UI ↔ Rust bridge | `src/bridge.js` |
| Liner green palette | `src/utils/labelPalette.js` (`greenLabel`) |

## Colors

The window is Liner green by default: a deep emerald field, pale ink and a lightning-green accent. In **Colors → Window**, choose **Album cover** to dye the window from each song's cover, as the Electron version did.

## Your own lyrics

Liner checks `%APPDATA%\Liner\lyrics\` before searching LRCLIB. Name files `Artist - Title.lrc` or `Title.lrc`. An image with the same name (`.jpg`, `.png`, `.webp`, up to 8 MB) replaces the album art. Open the folder from the tray menu (**Open Lyrics Folder**).

Settings live in `%APPDATA%\Liner\settings.json`, the same file the Electron version uses.

## Tests

```powershell
cd src-tauri
cargo test
```
