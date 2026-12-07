//! Reads what Windows is playing (Spotify, Apple Music, browsers, TIDAL) through the
//! Global System Media Transport Controls. Port of the .NET helper's `Program.cs`, now in-process.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use serde::Serialize;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub connected: bool,
    pub player_name: String,
    pub source_app_id: String,
    pub playback_status: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub position_ms: f64,
    pub duration_ms: f64,
    pub last_updated_unix_ms: i64,
    pub thumbnail_data_url: Option<String>,
    pub detected_players: Vec<String>,
}

impl MediaSnapshot {
    pub fn disconnected(player_name: &str, source_app_id: &str, detected: Vec<String>) -> Self {
        Self {
            connected: false,
            player_name: player_name.into(),
            source_app_id: source_app_id.into(),
            playback_status: "Stopped".into(),
            title: String::new(),
            artist: String::new(),
            album: String::new(),
            position_ms: 0.0,
            duration_ms: 0.0,
            last_updated_unix_ms: now_unix_ms(),
            thumbnail_data_url: None,
            detected_players: detected,
        }
    }
}

pub fn now_unix_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

pub fn friendly_player_name(app_id: &str) -> String {
    let lower = app_id.to_lowercase();
    let known = [
        ("spotify", "Spotify"),
        ("applemusic", "Apple Music"),
        ("apple.music", "Apple Music"),
        ("chrome", "Chrome"),
        ("msedge", "Edge"),
        ("edge", "Edge"),
        ("firefox", "Firefox"),
        ("tidal", "TIDAL"),
        ("foobar", "foobar2000"),
    ];
    if let Some((_, name)) = known.iter().find(|(needle, _)| lower.contains(needle)) {
        return (*name).to_string();
    }
    if app_id.trim().is_empty() {
        return "System Media".into();
    }
    let first = app_id.split('!').next().unwrap_or(app_id);
    let cleaned = first.split('.').next_back().unwrap_or(first);
    // Same as the .NET helper: drop ".exe" anywhere, ignoring case.
    let lower_cleaned = cleaned.to_lowercase();
    match lower_cleaned.find(".exe") {
        Some(i) => format!("{}{}", &cleaned[..i], &cleaned[i + 4..]),
        None => cleaned.to_string(),
    }
}

/// Bumped by "Reconnect media helper": the reader drops its session manager and asks again.
pub static RECONNECT: AtomicU64 = AtomicU64::new(0);

/// Starts the reader thread. `on_snapshot` gets a snapshot whenever anything about it changes.
pub fn spawn(on_snapshot: Arc<dyn Fn(MediaSnapshot) + Send + Sync>) {
    std::thread::Builder::new()
        .name("media-reader".into())
        .spawn(move || imp::run(on_snapshot))
        .expect("media reader thread starts");
}

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::Interface;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session,
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    use windows_future::IAsyncOperation;

    /// .NET ticks between 1601-01-01 (WinRT DateTime) and the Unix epoch, in 100 ns units.
    const EPOCH_DIFF_100NS: i64 = 116_444_736_000_000_000;

    struct Reader {
        last_track_key: Option<String>,
        cached_thumbnail: Option<String>,
    }

    pub fn run(on_snapshot: Arc<dyn Fn(MediaSnapshot) + Send + Sync>) {
        // SAFETY: initialises COM for this thread only; WinRT calls below need an apartment.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let mut last_emitted: Option<MediaSnapshot> = None;
        let mut emit = |snap: MediaSnapshot, force: bool| {
            if force || last_emitted.as_ref() != Some(&snap) {
                last_emitted = Some(snap.clone());
                on_snapshot(snap);
            }
        };

        loop {
            let generation = RECONNECT.load(Ordering::SeqCst);
            let manager = match Manager::RequestAsync().and_then(|op| op.get()) {
                Ok(m) => m,
                Err(e) => {
                    emit(
                        MediaSnapshot::disconnected("Unavailable", &e.message(), Vec::new()),
                        true,
                    );
                    std::thread::sleep(Duration::from_secs(3));
                    continue;
                }
            };
            let mut reader = Reader {
                last_track_key: None,
                cached_thumbnail: None,
            };
            // A reconnect re-sends the current track even if nothing changed.
            let mut force = true;
            while RECONNECT.load(Ordering::SeqCst) == generation {
                // A failed tick is a transient WinRT session switch; retry on the next one.
                if let Ok(snap) = reader.capture(&manager) {
                    emit(snap, force);
                    force = false;
                }
                std::thread::sleep(Duration::from_millis(750));
            }
        }
    }

    fn sessions(manager: &Manager) -> Vec<Session> {
        let Ok(list) = manager.GetSessions() else {
            return Vec::new();
        };
        let n = list.Size().unwrap_or(0);
        (0..n).filter_map(|i| list.GetAt(i).ok()).collect()
    }

    fn app_id(s: &Session) -> String {
        s.SourceAppUserModelId()
            .map(|h| h.to_string())
            .unwrap_or_default()
    }

    fn status(s: &Session) -> Option<Status> {
        s.GetPlaybackInfo().ok()?.PlaybackStatus().ok()
    }

    fn score(s: &Session) -> i32 {
        let mut score = match status(s) {
            Some(Status::Playing) => 100,
            Some(Status::Paused) => 40,
            _ => 0,
        };
        let id = app_id(s).to_lowercase();
        if id.contains("spotify") {
            score += 30;
        } else if id.contains("applemusic") || id.contains("apple") {
            score += 28;
        } else if id.contains("tidal") || id.contains("music") {
            score += 15;
        }
        score
    }

    fn status_name(s: Option<Status>) -> &'static str {
        match s {
            Some(Status::Closed) => "Closed",
            Some(Status::Opened) => "Opened",
            Some(Status::Changing) => "Changing",
            Some(Status::Playing) => "Playing",
            Some(Status::Paused) => "Paused",
            _ => "Stopped",
        }
    }

    impl Reader {
        fn capture(&mut self, manager: &Manager) -> windows::core::Result<MediaSnapshot> {
            let all = sessions(manager);
            let mut detected: Vec<String> = Vec::new();
            for s in &all {
                let name = friendly_player_name(&app_id(s));
                if !detected.contains(&name) {
                    detected.push(name);
                }
            }

            // Highest score wins; on a tie the first session, like LINQ's OrderByDescending.
            let session = if all.is_empty() {
                manager.GetCurrentSession().ok()
            } else {
                let mut best: Option<(&Session, i32)> = None;
                for s in &all {
                    let sc = score(s);
                    if best.is_none_or(|(_, b)| sc > b) {
                        best = Some((s, sc));
                    }
                }
                best.map(|(s, _)| s.clone())
            };

            let Some(session) = session else {
                self.last_track_key = None;
                self.cached_thumbnail = None;
                return Ok(MediaSnapshot::disconnected("None", "", detected));
            };

            let id = app_id(&session);
            let playback = status_name(status(&session));
            let timeline = session.GetTimelineProperties().ok();
            let props = session.TryGetMediaPropertiesAsync()?.get()?;
            let title = props
                .Title()
                .map(|h| h.to_string())
                .unwrap_or_default()
                .trim()
                .to_string();
            let artist = props
                .Artist()
                .map(|h| h.to_string())
                .unwrap_or_default()
                .trim()
                .to_string();
            let album = props
                .AlbumTitle()
                .map(|h| h.to_string())
                .unwrap_or_default()
                .trim()
                .to_string();

            let track_key = format!("{id}|{title}|{artist}|{album}");
            if self.last_track_key.as_deref() != Some(&track_key) {
                self.last_track_key = Some(track_key);
                self.cached_thumbnail = props.Thumbnail().ok().and_then(|t| read_thumbnail(&t));
            }

            let (pos, dur, updated) = match &timeline {
                Some(t) => (
                    t.Position().map_or(0.0, |s| s.Duration as f64 / 10_000.0),
                    t.EndTime().map_or(0.0, |s| s.Duration as f64 / 10_000.0),
                    t.LastUpdatedTime()
                        .ok()
                        .map(|d| d.UniversalTime)
                        .filter(|u| *u != 0),
                ),
                None => (0.0, 0.0, None),
            };
            let last_updated =
                updated.map_or_else(now_unix_ms, |u| (u - EPOCH_DIFF_100NS) / 10_000);

            Ok(MediaSnapshot {
                connected: true,
                player_name: friendly_player_name(&id),
                source_app_id: id,
                playback_status: playback.into(),
                title,
                artist,
                album,
                position_ms: pos.max(0.0),
                duration_ms: dur.max(0.0),
                last_updated_unix_ms: last_updated,
                thumbnail_data_url: self.cached_thumbnail.clone(),
                detected_players: detected,
            })
        }
    }

    fn read_thumbnail(thumb: &IRandomAccessStreamReference) -> Option<String> {
        let stream = thumb.OpenReadAsync().ok()?.get().ok()?;
        let size = stream.Size().ok()?;
        if size == 0 || size > 2_000_000 {
            return None;
        }
        let reader = DataReader::CreateDataReader(&stream).ok()?;
        let load: IAsyncOperation<u32> = reader.LoadAsync(size as u32).ok()?.cast().ok()?;
        let got = load.get().ok()?;
        let mut bytes = vec![0u8; got as usize];
        reader.ReadBytes(&mut bytes).ok()?;
        if bytes.is_empty() {
            return None;
        }
        let content_type = stream
            .ContentType()
            .map(|h| h.to_string())
            .unwrap_or_default();
        let content_type = if content_type.trim().is_empty() {
            "image/jpeg".to_string()
        } else {
            content_type
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:{content_type};base64,{b64}"))
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn run(on_snapshot: Arc<dyn Fn(MediaSnapshot) + Send + Sync>) {
        on_snapshot(MediaSnapshot::disconnected(
            "Unavailable",
            "Windows only",
            Vec::new(),
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::friendly_player_name;

    #[test]
    fn player_names() {
        assert_eq!(friendly_player_name("Spotify.exe"), "Spotify");
        assert_eq!(
            friendly_player_name("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"),
            "Apple Music"
        );
        assert_eq!(friendly_player_name("308046B0AF4A39CB"), "308046B0AF4A39CB");
        assert_eq!(friendly_player_name("C:\\Apps\\vlc.EXE"), "EXE");
        assert_eq!(friendly_player_name(""), "System Media");
    }
}
