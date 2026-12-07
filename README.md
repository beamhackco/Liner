<p align="center">
  <img src="brand/logo-512.png" width="180" alt="Liner logo: a pale record above a glowing green lyric line" />
</p>

<h1 align="center">Liner</h1>

<p align="center">
  <img src="https://img.shields.io/badge/rust-1.85%2B-1f9d55?labelColor=0d1117" alt="Rust 1.85+" />
  <img src="https://img.shields.io/badge/tauri-2-1f9d55?labelColor=0d1117" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/windows-10%20%7C%2011-1f9d55?labelColor=0d1117" alt="Windows 10 and 11" />
  <img src="https://img.shields.io/badge/lyric%20styles-27-1f9d55?labelColor=0d1117" alt="27 lyric styles" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1f9d55?labelColor=0d1117" alt="MIT licence" /></a>
  <a href="https://github.com/beamhackco/Liner/stargazers"><img src="https://img.shields.io/github/stars/beamhackco/Liner?style=flat&label=stars&color=1f9d55&labelColor=0d1117" alt="GitHub stars" /></a>
</p>

<p align="center">
  Word-by-word synced lyrics and an ambient lock screen for Windows. 27 lyric styles, reads Spotify, Apple Music and browser players. Rust (Tauri) + React.
</p>

<p align="center">
  <b>Quick start:</b> <a href="#run">Run</a> · <b>Decisions:</b> <a href="DECISIONS.md">DECISIONS.md</a> · <b>Code signing:</b> <a href="CODE_SIGNING_POLICY.md">policy</a>
</p>

<p align="center">
  A Rust (Tauri) rewrite of the original Electron Liner.
</p>

<p align="center">
  <img src="brand/screenshot-main.png" width="760" alt="Liner's main window: the Flow style on the demo track, with the style list below" />
</p>

## What it does

Liner reads what Spotify, Apple Music, TIDAL or a browser is playing, finds synced lyrics, and lights them up word by word in one of 27 styles: on its own stage, as a click-through overlay on your desktop, or as a full-screen lock screen with a clock (`Ctrl+Shift+L`).

<p align="center">
  <img src="brand/screenshot-lock-screen.png" width="760" alt="Liner's ambient lock screen: clock, now-playing cards and the Flow lyrics" />
</p>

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

## Releasing

Push a version tag and the [Release workflow](.github/workflows/release.yml) builds the installer on GitHub, tests it, and drafts a release with it attached:

```powershell
git tag v2.0.1
git push origin v2.0.1
```

The installer is signed through SignPath once the project is approved (see the [code signing policy](CODE_SIGNING_POLICY.md)). To switch signing on, add these under **Settings → Secrets and variables → Actions**:

| Kind | Name |
| --- | --- |
| Secret | `SIGNPATH_API_TOKEN` |
| Variable | `SIGNPATH_ORGANIZATION_ID` |
| Variable | `SIGNPATH_PROJECT_SLUG` |
| Variable | `SIGNPATH_SIGNING_POLICY_SLUG` |

In SignPath, the project's artifact configuration should be a ZIP that contains the installer, since that's how GitHub stores workflow artifacts: `<zip-file>` holding `<pe-file path="*-setup.exe">`.

## Licence

Liner is released under the [MIT licence](LICENSE). It bundles the LINE Seed Sans TH font (SIL Open Font License 1.1) and Lucide icon shapes (ISC); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
