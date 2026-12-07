//! settings.json: same file, keys and merge rules as the Electron app, so both read one file.

use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};

pub const STYLE_LABELS: &[(&str, &str)] = &[
    ("ship", "Ship"),
    ("flow", "Flow"),
    ("fisheye", "Fisheye"),
    ("visual", "Visual"),
    ("fisheye-visual", "Fisheye Visual"),
    ("codestyle", "Codestyle"),
    ("codestyle-visual", "Codestyle Visual"),
    ("branches", "Branches"),
    ("constellation", "Constellation"),
    ("native-messages", "Native Design"),
    ("native-notifications", "Native Design Notifications"),
    ("scifi-hologram", "Hologram"),
    ("scifi-oscilloscope", "Oscilloscope"),
    ("scifi-warp", "Warp Tunnel"),
    ("art-vinyl", "Vinyl Groove"),
    ("art-prism", "Prism"),
    ("art-brutalist", "DIA Brutalist"),
    ("art-cinema", "Cinema 35mm"),
    ("cute-stickers", "Kawaii Stickers"),
    ("cute-boba", "Boba Pop"),
    ("cute-moon", "Sleepy Moon"),
    ("action-ramp", "Speed Ramp"),
    ("action-slash", "Slash Cut"),
    ("movie-noir", "Noir Blinds"),
    ("movie-silent", "Silent Intertitle"),
    ("movie-vhs", "Found Footage"),
    ("movie-dossier", "Spy Dossier"),
];

pub fn style_label(id: &str) -> Option<&'static str> {
    STYLE_LABELS.iter().find(|(k, _)| *k == id).map(|(_, v)| *v)
}

/// The Liner green lyric colours, used by default and by "Reset colors".
pub fn green_colors() -> Value {
    json!({ "lyricText": "#effbea", "highlight": "#44ff83", "secondaryText": "#8fb89a" })
}

pub fn default_ambient_light() -> Value {
    json!({
        "enabled": false,
        "gradientMode": "two",
        "animationMode": "music",
        "speed": 100,
        "thickness": 38,
        "glow": 82,
        "balance": 60,
        "overrideColors": false,
        "primaryColor": "#36f07a",
        "secondaryColor": "#d4a93a",
        "showOnDesktop": true,
        "showOnLockScreen": true
    })
}

pub fn defaults() -> Value {
    json!({
        "selectedStyle": "flow",
        "pinnedStyles": ["flow", "visual", "native-messages", "codestyle", "constellation"],
        "fontScale": 100,
        "fontFamily": "Segoe UI Variable",
        "showWhileUnlocked": false,
        "keepScreenAwake": true,
        "autoAmbientOnIdle": false,
        "idleSeconds": 60,
        "enabledDisplays": {},
        // "green": the fixed Liner green window; "cover": dyed from the album cover.
        "windowTheme": "green",
        "matchAlbumCover": false,
        "colors": green_colors(),
        "demoMode": false,
        // The main window's style list, folded away to give the stage room.
        "stylesHidden": false,
        "themeEmoji": {},
        "ambientLight": default_ambient_light()
    })
}

fn obj(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

/// `{ ...a, ...b }`
fn spread(a: &Value, b: &Value) -> Value {
    let mut out = obj(a);
    out.extend(obj(b));
    Value::Object(out)
}

pub fn load(path: &Path) -> Value {
    let defaults = defaults();
    let Some(parsed) = std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok())
        .filter(Value::is_object)
    else {
        return defaults;
    };

    let mut s = spread(&defaults, &parsed);
    s["colors"] = spread(&defaults["colors"], &parsed["colors"]);
    s["enabledDisplays"] = Value::Object(obj(&parsed["enabledDisplays"]));
    s["themeEmoji"] = Value::Object(obj(&parsed["themeEmoji"]));
    s["ambientLight"] = spread(&defaults["ambientLight"], &parsed["ambientLight"]);

    // First run of the Rust app on settings from the Electron app: start in Liner green.
    // The album-cover look is one click away in Colors.
    if parsed.get("windowTheme").is_none() {
        s["windowTheme"] = json!("green");
        s["matchAlbumCover"] = json!(false);
        s["colors"] = green_colors();
        s["ambientLight"]["primaryColor"] = defaults["ambientLight"]["primaryColor"].clone();
        s["ambientLight"]["secondaryColor"] = defaults["ambientLight"]["secondaryColor"].clone();
    }

    if style_label(s["selectedStyle"].as_str().unwrap_or("")).is_none() {
        s["selectedStyle"] = defaults["selectedStyle"].clone();
    }
    if let Some(pins) = s["pinnedStyles"].as_array() {
        let kept: Vec<Value> = pins
            .iter()
            .filter(|p| p.as_str().and_then(style_label).is_some())
            .cloned()
            .collect();
        s["pinnedStyles"] = Value::Array(kept);
    }
    s
}

pub fn save(path: &Path, settings: &Value) {
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        let _ = std::fs::write(path, text);
    }
}

/// The patch merge of `update-settings`: nested objects merge one level deep.
pub fn apply_patch(current: &Value, patch: &Value) -> Value {
    let mut s = spread(current, patch);
    s["colors"] = if patch["colors"].is_object() {
        spread(&current["colors"], &patch["colors"])
    } else {
        current["colors"].clone()
    };
    s["enabledDisplays"] = if patch["enabledDisplays"].is_object() {
        spread(&current["enabledDisplays"], &patch["enabledDisplays"])
    } else {
        current["enabledDisplays"].clone()
    };
    s["themeEmoji"] = if patch["themeEmoji"].is_object() {
        spread(&current["themeEmoji"], &patch["themeEmoji"])
    } else {
        Value::Object(obj(&current["themeEmoji"]))
    };
    s["ambientLight"] = if patch["ambientLight"].is_object() {
        spread(
            &spread(&default_ambient_light(), &current["ambientLight"]),
            &patch["ambientLight"],
        )
    } else if current["ambientLight"].is_object() {
        current["ambientLight"].clone()
    } else {
        default_ambient_light()
    };
    s
}

/// %APPDATA%\Liner, moving the old BKC folder over once (shared with the Electron build).
pub fn data_dir() -> PathBuf {
    let app_data = std::env::var_os("APPDATA").map_or_else(|| PathBuf::from("."), PathBuf::from);
    let next = app_data.join("Liner");
    let old = app_data.join("bkc");
    if next.exists() || !old.exists() {
        return next;
    }
    match std::fs::rename(&old, &next) {
        Ok(()) => next,
        Err(_) => old,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_merges_nested() {
        let cur = defaults();
        let next = apply_patch(
            &cur,
            &json!({ "colors": { "highlight": "#000000" }, "fontScale": 120 }),
        );
        assert_eq!(next["colors"]["highlight"], "#000000");
        assert_eq!(next["colors"]["lyricText"], "#effbea");
        assert_eq!(next["fontScale"], 120);
        let lit = apply_patch(&next, &json!({ "ambientLight": { "enabled": true } }));
        assert_eq!(lit["ambientLight"]["enabled"], true);
        assert_eq!(lit["ambientLight"]["glow"], 82);
    }

    #[test]
    fn fresh_install_starts_on_flow() {
        let s = load(Path::new("this/settings/file/does/not/exist.json"));
        assert_eq!(s["selectedStyle"], "flow");
        assert_eq!(s["pinnedStyles"][0], "flow");
        assert_eq!(s["stylesHidden"], false);
    }

    #[test]
    fn old_settings_start_green_and_drop_unknown_styles() {
        let dir = std::env::temp_dir().join(format!("liner-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let file = dir.join("settings.json");
        std::fs::write(
            &file,
            r##"{"selectedStyle":"gone","pinnedStyles":["visual","gone"],"matchAlbumCover":true,"colors":{"highlight":"#38bdf8"},"fontScale":115}"##,
        )
        .expect("write");
        let s = load(&file);
        assert_eq!(s["selectedStyle"], "flow");
        assert_eq!(s["pinnedStyles"], json!(["visual"]));
        assert_eq!(s["windowTheme"], "green");
        assert_eq!(s["matchAlbumCover"], false);
        assert_eq!(s["colors"]["highlight"], "#44ff83");
        assert_eq!(s["fontScale"], 115);
        let _ = std::fs::remove_dir_all(dir);
    }
}
