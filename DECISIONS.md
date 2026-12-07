# Decisions

## ADR-001: Tauri, keeping the React UI
Status: accepted (2026-12-07)
Context: The Electron app has 27 lyric styles in about 7,000 lines of React and CSS. A pure Rust UI would mean drawing every style again.
Decision: Rust (Tauri 2) replaces Electron's main process and the .NET media helper. The React UI moves over with only a bridge (`src/bridge.js`) in place of Electron's preload.
Consequences: Same UI and styles; a smaller app with no Node or .NET runtime. The UI still runs in WebView2.

## ADR-002: Liner green by default, album-cover dye optional
Status: accepted (2026-12-07)
Context: The user asked for a green theme like their reference images, with the album-cover dye still available.
Decision: New setting `windowTheme`: `green` (default) or `cover`. Green is a fixed two-colour print (`greenLabel()`): emerald field, pale ink, `#44ff83` accent, with a faint green glow. Default lyric colours and rim light are green too, and the rim light's second colour is gold.
Consequences: The first time the Rust app opens settings from the Electron app (no `windowTheme` key), it switches them to green once. Colors → Window → Album cover restores the old look.

## ADR-003: Same data folder as the Electron build
Status: accepted (2026-12-07)
Context: Users keep `.lrc` files and settings in `%APPDATA%\Liner`.
Decision: The Rust app reads and writes the same `settings.json` and `lyrics` folder, and still moves an old `%APPDATA%\bkc` folder over once.
Consequences: Both builds can run on one machine, but not at the same time: both hold Ctrl+Shift+L and Ctrl+Shift+A.

## ADR-004: Behaviour kept from the original
Status: accepted (2026-12-07)
Decision: The LRC parser, word-timing estimates, LRCLIB matching, title cleaning, file-name keys, session choice, player names and beat detection are line-for-line ports. Times stay in milliseconds as floats, `Math.round` rounds halves up, and lengths count UTF-16 units like JavaScript. Unit tests in each module pin this behaviour.
Consequences: Display ids are now Windows monitor names (`\\.\DISPLAY1`) instead of Electron numbers, so the per-monitor choice is asked again once: each display starts on if it is the primary.
