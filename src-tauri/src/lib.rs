//! Liner: the Rust side of the app (Tauri). It owns what Electron's main process and the .NET
//! media helper did: reading the media player, lyrics, settings, the tray, the per-monitor
//! overlay windows, keep-awake and the shortcuts. The React UI talks to it through the commands
//! below and the `liner:state` / `liner:audio` events.

mod audio;
mod lyrics;
mod media;
mod power;
mod settings;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl,
    WebviewWindowBuilder, WindowEvent, Wry,
};

use lyrics::{LocalCover, Lyrics};
use media::MediaSnapshot;

const MAIN: &str = "main";
const TRAY: &str = "liner-tray";
const STATE_EVENT: &str = "liner:state";
const AUDIO_EVENT: &str = "liner:audio";

static QUITTING: AtomicBool = AtomicBool::new(false);

struct Core {
    settings: Value,
    media: MediaSnapshot,
    lyrics: Lyrics,
    timing_offset_ms: f64,
    ambient_active: bool,
    last_track_key: String,
    /// Cover image from the lyrics folder for the current track; replaces the player's artwork.
    local_cover: Option<LocalCover>,
    /// Display id -> overlay window label.
    overlays: BTreeMap<String, String>,
    next_overlay: u32,
}

struct Shared {
    core: Mutex<Core>,
    settings_path: PathBuf,
    lyrics_dir: PathBuf,
}

type St = Arc<Shared>;

fn state(app: &AppHandle) -> St {
    app.state::<St>().inner().clone()
}

/// Never held across a window or tray call: those can wait on the UI thread, which may be
/// waiting for this lock.
fn lock(st: &Shared) -> MutexGuard<'_, Core> {
    st.core
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ---------------------------------------------------------------------------------------------
// Displays

#[derive(Clone, PartialEq)]
struct Display {
    id: String,
    label: String,
    is_primary: bool,
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    logical_width: u32,
    logical_height: u32,
}

fn monitors(app: &AppHandle) -> Vec<Display> {
    let primary = app
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());
    app.available_monitors()
        .unwrap_or_default()
        .into_iter()
        .enumerate()
        .map(|(idx, m)| {
            let id = m
                .name()
                .cloned()
                .unwrap_or_else(|| format!("display-{}", idx + 1));
            let is_primary = primary.as_deref() == Some(id.as_str());
            let scale = m.scale_factor().max(0.1);
            Display {
                label: if is_primary {
                    "Primary Display".into()
                } else {
                    format!("Display {}", idx + 1)
                },
                is_primary,
                position: *m.position(),
                size: *m.size(),
                logical_width: (f64::from(m.size().width) / scale).round() as u32,
                logical_height: (f64::from(m.size().height) / scale).round() as u32,
                id,
            }
        })
        .collect()
}

/// Whether each display shows lyrics; a display seen for the first time is on only if primary.
fn display_enabled(core: &mut Core, d: &Display) -> bool {
    if !core.settings["enabledDisplays"].is_object() {
        core.settings["enabledDisplays"] = json!({});
    }
    let slot = &mut core.settings["enabledDisplays"][&d.id];
    if slot.is_null() {
        *slot = json!(d.is_primary);
    }
    slot.as_bool().unwrap_or(false)
}

// ---------------------------------------------------------------------------------------------
// State to the UI

fn full_state(core: &mut Core, displays: &[Display]) -> Value {
    let mut media = serde_json::to_value(&core.media).unwrap_or(Value::Null);
    if let Some(cover) = &core.local_cover {
        media["thumbnailDataUrl"] = json!(cover.data_url);
        media["coverFile"] = json!(cover.file);
    }
    let list: Vec<Value> = displays
        .iter()
        .map(|d| {
            json!({
                "id": d.id,
                "label": d.label,
                "isPrimary": d.is_primary,
                "width": d.logical_width,
                "height": d.logical_height,
                "enabled": display_enabled(core, d),
            })
        })
        .collect();
    json!({
        "settings": core.settings,
        "media": media,
        "lyrics": core.lyrics,
        "timingOffsetMs": core.timing_offset_ms,
        "ambientActive": core.ambient_active,
        "displays": list,
    })
}

fn current_state(app: &AppHandle) -> Value {
    let displays = monitors(app);
    let st = state(app);
    let mut core = lock(&st);
    full_state(&mut core, &displays)
}

fn broadcast(app: &AppHandle) {
    let payload = current_state(app);
    let _ = app.emit(STATE_EVENT, payload);
}

fn broadcast_audio(app: &AppHandle, frame: &audio::AudioFrame) {
    let st = state(app);
    let (rim_on, overlay_labels): (bool, Vec<String>) = {
        let core = lock(&st);
        (
            core.settings["ambientLight"]["enabled"]
                .as_bool()
                .unwrap_or(false),
            core.overlays.values().cloned().collect(),
        )
    };
    if let Some(main) = app.get_webview_window(MAIN) {
        if main.is_visible().unwrap_or(false) && !main.is_minimized().unwrap_or(false) {
            let _ = app.emit_to(MAIN, AUDIO_EVENT, frame);
        }
    }
    if rim_on {
        for label in overlay_labels {
            let _ = app.emit_to(label.as_str(), AUDIO_EVENT, frame);
        }
    }
}

fn save_settings(st: &Shared, core: &Core) {
    settings::save(&st.settings_path, &core.settings);
}

// ---------------------------------------------------------------------------------------------
// Windows

fn create_main_window(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("Liner")
        .inner_size(1120.0, 760.0)
        .min_inner_size(920.0, 640.0)
        .decorations(false)
        .background_color(Color(7, 20, 13, 255))
        .visible(true)
        .build()?;
    Ok(())
}

fn show_main(app: &AppHandle) {
    match app.get_webview_window(MAIN) {
        Some(w) => {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
        None => {
            let _ = create_main_window(app);
        }
    }
}

/// One transparent, always-on-top window per enabled display while the lock screen, the
/// unlocked overlay or the desktop rim light needs it. Click-through unless in the lock screen.
fn sync_overlays(app: &AppHandle) {
    let displays = monitors(app);
    let st = state(app);
    let (wanted, unwanted, ambient) = {
        let mut core = lock(&st);
        let s = &core.settings;
        let desktop_rim = s["ambientLight"]["enabled"].as_bool().unwrap_or(false)
            && s["ambientLight"]["showOnDesktop"]
                .as_bool()
                .unwrap_or(false);
        let show =
            core.ambient_active || s["showWhileUnlocked"].as_bool().unwrap_or(false) || desktop_rim;
        let mut wanted = Vec::new();
        if show {
            for d in &displays {
                if !display_enabled(&mut core, d) {
                    continue;
                }
                let label = match core.overlays.get(&d.id) {
                    Some(l) => l.clone(),
                    None => {
                        core.next_overlay += 1;
                        let l = format!("overlay-{}", core.next_overlay);
                        core.overlays.insert(d.id.clone(), l.clone());
                        l
                    }
                };
                wanted.push((d.clone(), label));
            }
        }
        let keep: Vec<&String> = wanted.iter().map(|(d, _)| &d.id).collect();
        let gone: Vec<(String, String)> = core
            .overlays
            .iter()
            .filter(|(id, _)| !keep.contains(id))
            .map(|(a, b)| (a.clone(), b.clone()))
            .collect();
        for (id, _) in &gone {
            core.overlays.remove(id);
        }
        (wanted, gone, core.ambient_active)
    };

    for (d, label) in wanted {
        let win = match app.get_webview_window(&label) {
            Some(w) => w,
            None => {
                let built =
                    WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
                        .title("Liner")
                        .decorations(false)
                        .transparent(true)
                        .background_color(Color(0, 0, 0, 0))
                        .resizable(false)
                        .skip_taskbar(true)
                        .shadow(false)
                        .always_on_top(true)
                        .focusable(ambient)
                        .focused(ambient)
                        .visible(false)
                        .build();
                match built {
                    Ok(w) => w,
                    Err(_) => continue,
                }
            }
        };
        let _ = win.set_position(d.position);
        let _ = win.set_size(d.size);
        let _ = win.set_always_on_top(true);
        if ambient {
            let _ = win.set_focusable(true);
            let _ = win.set_ignore_cursor_events(false);
            let _ = win.show();
            let _ = win.set_focus();
        } else {
            let _ = win.set_focusable(false);
            let _ = win.set_ignore_cursor_events(true);
            let _ = win.show();
        }
    }
    for (_, label) in unwanted {
        if let Some(w) = app.get_webview_window(&label) {
            let _ = w.destroy();
        }
    }
}

fn update_power(app: &AppHandle) {
    let st = state(app);
    let keep = {
        let core = lock(&st);
        core.settings["keepScreenAwake"].as_bool().unwrap_or(false)
            && (core.media.playback_status == "Playing" || core.ambient_active)
    };
    power::keep_display_awake(keep);
}

fn set_ambient(app: &AppHandle, on: bool) {
    lock(&state(app)).ambient_active = on;
    sync_overlays(app);
    update_power(app);
    rebuild_tray(app);
    broadcast(app);
}

/// After any settings change: save, then bring windows, keep-awake, tray and UI in line.
fn settings_changed(app: &AppHandle) {
    {
        let st = state(app);
        let core = lock(&st);
        save_settings(&st, &core);
    }
    sync_overlays(app);
    update_power(app);
    rebuild_tray(app);
    broadcast(app);
}

fn toggle_rim_light(app: &AppHandle) {
    {
        let st = state(app);
        let mut core = lock(&st);
        let current = core.settings["ambientLight"].clone();
        let on = current["enabled"].as_bool().unwrap_or(false);
        let mut next = settings::default_ambient_light();
        if let (Some(n), Some(c)) = (next.as_object_mut(), current.as_object()) {
            n.extend(c.clone());
        }
        next["enabled"] = json!(!on);
        core.settings["ambientLight"] = next;
    }
    settings_changed(app);
}

fn open_lyrics_dir(app: &AppHandle) {
    let dir = state(app).lyrics_dir.clone();
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::process::Command::new("explorer").arg(&dir).spawn();
}

// ---------------------------------------------------------------------------------------------
// Tray

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let displays = monitors(app);
    let st = state(app);
    let (settings, ambient, display_rows) = {
        let mut core = lock(&st);
        let rows: Vec<(String, String, bool)> = displays
            .iter()
            .map(|d| {
                let on = display_enabled(&mut core, d);
                (
                    d.id.clone(),
                    format!("{} ({}x{})", d.label, d.logical_width, d.logical_height),
                    on,
                )
            })
            .collect();
        (core.settings.clone(), core.ambient_active, rows)
    };
    let flag = |k: &str| settings[k].as_bool().unwrap_or(false);
    let none = None::<&str>;

    let selected = settings["selectedStyle"].as_str().unwrap_or("");
    let pins: Vec<CheckMenuItem<Wry>> = settings["pinnedStyles"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .map(|id| {
            let label = settings::style_label(&id).unwrap_or(&id).to_string();
            CheckMenuItem::with_id(app, format!("pin:{id}"), label, true, id == selected, none)
        })
        .collect::<tauri::Result<_>>()?;
    let empty_pins = MenuItem::with_id(app, "no-pins", "No pinned styles", false, none)?;
    let pin_refs: Vec<&dyn IsMenuItem<Wry>> = if pins.is_empty() {
        vec![&empty_pins]
    } else {
        pins.iter().map(|p| p as &dyn IsMenuItem<Wry>).collect()
    };
    let pinned = Submenu::with_items(app, "Pinned Styles", true, &pin_refs)?;

    let scale = settings["fontScale"].as_f64().unwrap_or(100.0).round() as i64;
    let sizes: Vec<CheckMenuItem<Wry>> = [85, 100, 115, 130]
        .iter()
        .map(|v| {
            CheckMenuItem::with_id(
                app,
                format!("size:{v}"),
                format!("{v}%"),
                true,
                scale == *v,
                none,
            )
        })
        .collect::<tauri::Result<_>>()?;
    let size_refs: Vec<&dyn IsMenuItem<Wry>> =
        sizes.iter().map(|p| p as &dyn IsMenuItem<Wry>).collect();
    let text_size = Submenu::with_items(app, "Text Size", true, &size_refs)?;

    let screens: Vec<CheckMenuItem<Wry>> = display_rows
        .iter()
        .map(|(id, label, on)| {
            CheckMenuItem::with_id(app, format!("display:{id}"), label, true, *on, none)
        })
        .collect::<tauri::Result<_>>()?;
    let no_screens = MenuItem::with_id(app, "no-displays", "No displays found", false, none)?;
    let screen_refs: Vec<&dyn IsMenuItem<Wry>> = if screens.is_empty() {
        vec![&no_screens]
    } else {
        screens.iter().map(|p| p as &dyn IsMenuItem<Wry>).collect()
    };
    let display_menu = Submenu::with_items(app, "Displays", true, &screen_refs)?;

    let ambient_label = if ambient {
        "Exit Ambient Lock Screen (Ctrl+Shift+L)"
    } else {
        "Enter Ambient Lock Screen (Ctrl+Shift+L)"
    };
    let rim_on = settings["ambientLight"]["enabled"]
        .as_bool()
        .unwrap_or(false);

    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Open Liner", true, none)?,
            &MenuItem::with_id(app, "ambient", ambient_label, true, none)?,
            &PredefinedMenuItem::separator(app)?,
            &pinned,
            &PredefinedMenuItem::separator(app)?,
            &CheckMenuItem::with_id(
                app,
                "awake",
                "Keep Screen Awake",
                true,
                flag("keepScreenAwake"),
                none,
            )?,
            &CheckMenuItem::with_id(
                app,
                "unlocked",
                "Show Lyrics While Unlocked",
                true,
                flag("showWhileUnlocked"),
                none,
            )?,
            &CheckMenuItem::with_id(
                app,
                "rim",
                "Ambient Rim Lighting (Ctrl+Shift+A)",
                true,
                rim_on,
                none,
            )?,
            &text_size,
            &display_menu,
            &MenuItem::with_id(app, "lyrics-folder", "Open Lyrics Folder", true, none)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit Liner", true, none)?,
        ],
    )
}

fn rebuild_tray(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY) else {
        return;
    };
    if let Ok(menu) = build_menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    let st = state(app);
    let toggle = |key: &str| {
        let mut core = lock(&st);
        let on = core.settings[key].as_bool().unwrap_or(false);
        core.settings[key] = json!(!on);
    };
    match id {
        "open" => show_main(app),
        "ambient" => {
            let on = lock(&st).ambient_active;
            set_ambient(app, !on);
        }
        "awake" => {
            toggle("keepScreenAwake");
            settings_changed(app);
        }
        "unlocked" => {
            toggle("showWhileUnlocked");
            settings_changed(app);
        }
        "rim" => toggle_rim_light(app),
        "lyrics-folder" => open_lyrics_dir(app),
        "quit" => {
            QUITTING.store(true, Ordering::SeqCst);
            power::keep_display_awake(false);
            app.exit(0);
        }
        _ => {
            if let Some(style) = id.strip_prefix("pin:") {
                lock(&st).settings["selectedStyle"] = json!(style);
            } else if let Some(size) = id.strip_prefix("size:") {
                lock(&st).settings["fontScale"] = json!(size.parse::<i64>().unwrap_or(100));
            } else if let Some(display) = id.strip_prefix("display:") {
                let mut core = lock(&st);
                let on = core.settings["enabledDisplays"][display]
                    .as_bool()
                    .unwrap_or(false);
                core.settings["enabledDisplays"][display] = json!(!on);
            } else {
                return;
            }
            settings_changed(app);
        }
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray@2x.png"))?;
    TrayIconBuilder::with_id(TRAY)
        .icon(icon)
        .tooltip("Liner — Word-by-Word Lyrics")
        .menu(&build_menu(app)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Media and lyrics

fn load_lyrics(app: AppHandle, snap: MediaSnapshot, track_key: String) {
    tauri::async_runtime::spawn(async move {
        let st = state(&app);
        let fetched = lyrics::fetch_synced_lyrics(
            &snap.title,
            &snap.artist,
            &snap.album,
            snap.duration_ms,
            &st.lyrics_dir,
        )
        .await;
        {
            // The track may have changed while this was in flight.
            let mut core = lock(&st);
            if core.last_track_key == track_key {
                core.lyrics = Lyrics {
                    loading: false,
                    ..fetched
                };
            }
        }
        broadcast(&app);
    });
}

fn on_media_snapshot(app: &AppHandle, snap: MediaSnapshot) {
    let st = state(app);
    let new_track = {
        let mut core = lock(&st);
        core.media = snap.clone();
        let key = format!("{}|{}", snap.artist, snap.title).trim().to_string();
        if key == core.last_track_key {
            None
        } else {
            core.last_track_key = key.clone();
            core.timing_offset_ms = 0.0; // the timing nudge is per track
            core.local_cover = lyrics::find_local_cover(&st.lyrics_dir, &snap.title, &snap.artist);
            if snap.title.is_empty() {
                core.lyrics = Lyrics::empty(false);
                None
            } else {
                core.lyrics = Lyrics::empty(true);
                Some(key)
            }
        }
    };
    if let Some(key) = new_track {
        broadcast(app);
        load_lyrics(app.clone(), snap, key);
    }
    update_power(app);
    broadcast(app);
}

/// Re-check the current track when a file in the lyrics folder is added, edited or removed, so a
/// dropped-in .lrc shows up without skipping the song.
fn watch_lyrics_folder(app: &AppHandle) {
    use notify::Watcher;
    let dir = state(app).lyrics_dir.clone();
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let Ok(mut watcher) =
        notify::recommended_watcher(move |_res: notify::Result<notify::Event>| {
            let _ = tx.send(());
        })
    else {
        return;
    };
    if watcher
        .watch(&dir, notify::RecursiveMode::NonRecursive)
        .is_err()
    {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let _watcher = watcher; // lives as long as this thread
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(400)).is_ok() {}
            let st = state(&app);
            let job = {
                let mut core = lock(&st);
                if core.media.title.is_empty() {
                    None
                } else {
                    let (title, artist) = (core.media.title.clone(), core.media.artist.clone());
                    core.local_cover = lyrics::find_local_cover(&st.lyrics_dir, &title, &artist);
                    Some((core.media.clone(), core.last_track_key.clone()))
                }
            };
            if let Some((snap, key)) = job {
                broadcast(&app);
                load_lyrics(app.clone(), snap, key);
            }
        }
    });
}

/// Every 3 s: start the lock screen after the idle time, and follow displays being plugged in.
fn start_monitors(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last_displays = monitors(&app);
        loop {
            std::thread::sleep(Duration::from_secs(3));
            let st = state(&app);
            let go_ambient = {
                let core = lock(&st);
                let s = &core.settings;
                let auto = s["autoAmbientOnIdle"].as_bool().unwrap_or(false);
                let playing = core.media.playback_status == "Playing"
                    || s["demoMode"].as_bool().unwrap_or(false);
                let limit = s["idleSeconds"]
                    .as_u64()
                    .filter(|v| *v != 0)
                    .unwrap_or(60)
                    .max(15);
                auto && !core.ambient_active && playing && power::system_idle_seconds() >= limit
            };
            if go_ambient {
                set_ambient(&app, true);
            }
            let now = monitors(&app);
            if now != last_displays {
                last_displays = now;
                sync_overlays(&app);
                rebuild_tray(&app);
                broadcast(&app);
            }
        }
    });
}

// ---------------------------------------------------------------------------------------------
// Commands (window.linerAPI in the UI)

#[tauri::command]
async fn get_state(app: AppHandle) -> Value {
    current_state(&app)
}

#[tauri::command]
async fn update_settings(app: AppHandle, patch: Value) -> Value {
    {
        let st = state(&app);
        let mut core = lock(&st);
        core.settings = settings::apply_patch(&core.settings, &patch);
    }
    settings_changed(&app);
    current_state(&app)
}

#[tauri::command]
async fn nudge_timing(app: AppHandle, delta_ms: f64) -> f64 {
    let next = {
        let st = state(&app);
        let mut core = lock(&st);
        core.timing_offset_ms = (core.timing_offset_ms + delta_ms).clamp(-10_000.0, 10_000.0);
        core.timing_offset_ms
    };
    broadcast(&app);
    next
}

#[tauri::command]
async fn open_lyrics_folder(app: AppHandle) {
    open_lyrics_dir(&app);
}

#[tauri::command]
async fn refresh_media(app: AppHandle) -> bool {
    lock(&state(&app)).last_track_key.clear();
    media::RECONNECT.fetch_add(1, Ordering::SeqCst);
    true
}

#[tauri::command]
async fn toggle_ambient(app: AppHandle, force_state: Option<bool>) -> bool {
    let next = force_state.unwrap_or_else(|| !lock(&state(&app)).ambient_active);
    set_ambient(&app, next);
    next
}

#[tauri::command]
async fn window_action(app: AppHandle, action: String) {
    let Some(w) = app.get_webview_window(MAIN) else {
        return;
    };
    match action.as_str() {
        "minimize" => {
            let _ = w.minimize();
        }
        "maximize" => {
            let _ = if w.is_maximized().unwrap_or(false) {
                w.unmaximize()
            } else {
                w.maximize()
            };
        }
        "close" => {
            let _ = w.hide();
        }
        _ => {}
    }
}

// ---------------------------------------------------------------------------------------------

fn shortcuts() -> tauri::plugin::TauriPlugin<Wry> {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut, ShortcutState};
    let lock_screen = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyL);
    let rim = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyA);
    tauri_plugin_global_shortcut::Builder::new()
        .with_shortcuts([lock_screen, rim])
        .unwrap_or_else(|_| tauri_plugin_global_shortcut::Builder::new())
        .with_handler(move |app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            if shortcut == &lock_screen {
                let on = lock(&state(app)).ambient_active;
                set_ambient(app, !on);
            } else if shortcut == &rim {
                toggle_rim_light(app);
            }
        })
        .build()
}

pub fn run() {
    let data_dir = settings::data_dir();
    let settings_path = data_dir.join("settings.json");
    let shared: St = Arc::new(Shared {
        core: Mutex::new(Core {
            settings: settings::load(&settings_path),
            media: MediaSnapshot::disconnected("None", "", Vec::new()),
            lyrics: Lyrics::empty(false),
            timing_offset_ms: 0.0,
            ambient_active: false,
            last_track_key: String::new(),
            local_cover: None,
            overlays: BTreeMap::new(),
            next_overlay: 0,
        }),
        settings_path,
        // Drop "Artist - Title.lrc" files here to use your own lyrics instead of LRCLIB.
        lyrics_dir: data_dir.join("lyrics"),
    });

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_main(app)
        }))
        .plugin(shortcuts())
        .manage(shared)
        .invoke_handler(tauri::generate_handler![
            get_state,
            update_settings,
            nudge_timing,
            open_lyrics_folder,
            refresh_media,
            toggle_ambient,
            window_action
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN && !QUITTING.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            setup_tray(&handle)?;
            create_main_window(&handle)?;
            sync_overlays(&handle);

            let media_app = handle.clone();
            media::spawn(Arc::new(move |snap| on_media_snapshot(&media_app, snap)));
            let audio_app = handle.clone();
            audio::spawn(move |frame| broadcast_audio(&audio_app, &frame));

            start_monitors(&handle);
            watch_lyrics_folder(&handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Liner failed to start");

    app.run(|_app, event| match event {
        // Closing windows never quits; the tray's Quit does.
        RunEvent::ExitRequested { api, code, .. }
            if code.is_none() && !QUITTING.load(Ordering::SeqCst) =>
        {
            api.prevent_exit();
        }
        RunEvent::Exit => power::keep_display_awake(false),
        _ => {}
    });
}
