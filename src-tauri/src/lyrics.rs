//! Synced lyrics: LRC parsing with per-word timing, the user's local lyrics folder, and LRCLIB.
//! A faithful port of the Electron app's `electron/lyrics.cjs`.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use base64::Engine;
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use unicode_normalization::UnicodeNormalization;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub text: String,
    pub start_ms: f64,
    pub end_ms: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub start_ms: f64,
    pub end_ms: f64,
    pub text: String,
    pub words: Vec<Word>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    pub found: bool,
    pub loading: bool,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    pub granularity: String,
    pub lines: Vec<Line>,
}

impl Lyrics {
    pub fn empty(loading: bool) -> Self {
        Self {
            found: false,
            loading,
            source: "LRCLIB".into(),
            file: None,
            granularity: "none".into(),
            lines: Vec::new(),
        }
    }
}

pub struct LocalCover {
    pub file: String,
    pub data_url: String,
}

static LINE_TIME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]").expect("valid regex"));
static WORD_TIME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>").expect("valid regex"));
static SYLLABLE_SUFFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$").expect("valid regex"));
static VOWEL_GROUP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[aeiouy]{1,2}").expect("valid regex"));
static TITLE_PAREN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\s*\((?:feat\.|ft\.|with|remaster|deluxe|radio edit|explicit|clean)[^)]*\)")
        .expect("valid regex")
});
static TITLE_BRACKET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\s*\[(?:feat\.|ft\.|remaster|explicit|clean)[^\]]*\]").expect("valid regex")
});
static TITLE_SUFFIX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\s*-\s*(?:Remastered|Single Version|Radio Edit|Live).*$").expect("valid regex")
});
static NOT_ALNUM: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^a-z0-9]+").expect("valid regex"));
static NOT_LETTER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^\p{L}\p{M}\p{N}]+").expect("valid regex"));

static CACHE: LazyLock<Mutex<HashMap<String, Lyrics>>> = LazyLock::new(Default::default);

/// JavaScript's `Math.round`: halves round up.
fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// JavaScript string length (UTF-16 code units), which the timing heuristics are tuned on.
fn js_len(s: &str) -> f64 {
    s.encode_utf16().count() as f64
}

fn parse_timestamp(min: &str, sec: &str, frac: Option<&str>) -> f64 {
    let min: f64 = min.parse().unwrap_or(0.0);
    let sec: f64 = sec.parse().unwrap_or(0.0);
    let frac = frac
        .and_then(|f| format!("0.{f}").parse::<f64>().ok())
        .unwrap_or(0.0);
    js_round((min * 60.0 + sec + frac) * 1000.0)
}

fn caps_time(c: &regex::Captures) -> f64 {
    parse_timestamp(&c[1], &c[2], c.get(3).map(|m| m.as_str()))
}

fn estimate_syllables(word: &str) -> usize {
    let w: String = word
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_lowercase())
        .collect();
    if w.is_empty() || w.len() <= 3 {
        return 1;
    }
    let trimmed = SYLLABLE_SUFFIX.replace(&w, "");
    let trimmed = trimmed.strip_prefix('y').unwrap_or(&trimmed);
    VOWEL_GROUP.find_iter(trimmed).count().max(1)
}

/// Parses LRC text (line-synced or enhanced `<mm:ss.xx>` word-synced) into timed lines and words.
pub fn parse_lrc(text: &str, track_duration_ms: f64) -> (Vec<Line>, &'static str) {
    let mut parsed: Vec<(f64, String, Option<Vec<Word>>)> = Vec::new();
    let mut has_enhanced = false;

    for raw in text.split('\n') {
        let raw = raw.strip_suffix('\r').unwrap_or(raw);
        let stamps: Vec<f64> = LINE_TIME
            .captures_iter(raw)
            .map(|c| caps_time(&c))
            .collect();
        if stamps.is_empty() {
            continue;
        }
        let body_owned = LINE_TIME.replace_all(raw, "");
        let body = body_owned.trim();
        if body.is_empty() {
            continue;
        }

        for &start in &stamps {
            let marks: Vec<regex::Captures> = WORD_TIME.captures_iter(body).collect();
            if marks.is_empty() {
                parsed.push((start, body.to_string(), None));
                continue;
            }
            has_enhanced = true;
            let mut words = Vec::new();
            for (i, m) in marks.iter().enumerate() {
                let whole = m.get(0).expect("group 0 always matches");
                let w_start = caps_time(m);
                let text_end = marks
                    .get(i + 1)
                    .map_or(body.len(), |n| n.get(0).expect("group 0").start());
                let chunk = body[whole.end()..text_end].trim();
                if chunk.is_empty() {
                    continue;
                }
                let subs: Vec<&str> = chunk.split_whitespace().collect();
                let next_start = match marks.get(i + 1) {
                    Some(n) => caps_time(n),
                    None => w_start + (js_len(chunk) * 65.0).max(350.0),
                };
                let span = (next_start - w_start).max(120.0);
                let n = subs.len() as f64;
                for (idx, sw) in subs.iter().enumerate() {
                    let idx = idx as f64;
                    words.push(Word {
                        text: (*sw).to_string(),
                        start_ms: w_start + js_round(span * idx / n),
                        end_ms: w_start + js_round(span * (idx + 1.0) / n),
                    });
                }
            }
            let plain = words
                .iter()
                .map(|w| w.text.as_str())
                .collect::<Vec<_>>()
                .join(" ");
            if !plain.is_empty() {
                parsed.push((start, plain, Some(words)));
            }
        }
    }

    parsed.sort_by(|a, b| a.0.total_cmp(&b.0));

    let starts: Vec<f64> = parsed.iter().map(|p| p.0).collect();
    let mut lines = Vec::with_capacity(parsed.len());
    for (i, (start, text, words)) in parsed.into_iter().enumerate() {
        let default_dur = (js_len(&text) * 80.0).clamp(1800.0, 6000.0);
        let end = match starts.get(i + 1) {
            Some(next) => (start + 400.0).max(next - 40.0),
            None if track_duration_ms > start + 500.0 => {
                track_duration_ms.min(start + default_dur + 1500.0)
            }
            None => start + default_dur,
        };
        let words = words.unwrap_or_else(|| estimate_words(&text, start, end));
        lines.push(Line {
            start_ms: start,
            end_ms: end,
            text,
            words,
        });
    }

    let granularity = if lines.is_empty() {
        "none"
    } else if has_enhanced {
        "word-by-word"
    } else {
        "line-by-line"
    };
    (lines, granularity)
}

/// Line-synced lyrics only give a start time per line, so estimate each word. Words are weighted
/// by syllables, and the line is assumed to be sung at a natural pace (about 5 syllables a second)
/// instead of being stretched across a long instrumental gap.
fn estimate_words(text: &str, start: f64, end: f64) -> Vec<Word> {
    let tokens: Vec<&str> = text.split_whitespace().collect();
    let weights: Vec<f64> = tokens
        .iter()
        .map(|t| estimate_syllables(t) as f64 + 0.6)
        .collect();
    let total: f64 = weights.iter().sum();
    let total = if total == 0.0 { 1.0 } else { total };
    let available = (end - start - 60.0).max(300.0);
    let natural = total * 190.0 + 200.0;
    let spare = available - natural;
    let line_span = if spare > 4500.0 {
        available.min(natural * 1.4)
    } else {
        available * 0.92
    };
    let mut cursor = start;
    tokens
        .iter()
        .zip(&weights)
        .map(|(token, w)| {
            let dur = js_round(line_span * w / total).max(90.0);
            let word = Word {
                text: (*token).to_string(),
                start_ms: cursor,
                end_ms: end.min(cursor + dur),
            };
            cursor += dur;
            word
        })
        .collect()
}

pub fn clean_track_title(title: &str) -> String {
    let s = TITLE_PAREN.replace_all(title, "");
    let s = TITLE_BRACKET.replace_all(&s, "");
    let s = TITLE_SUFFIX.replace(&s, "");
    s.trim().to_string()
}

fn norm(text: &str) -> String {
    let lowered: String = text.to_lowercase().nfkd().collect();
    NOT_ALNUM.replace_all(&lowered, " ").trim().to_string()
}

/// Filename key for the local lyrics folder: letters, marks and digits in any script, everything
/// else dropped, so "AC/DC - T.N.T." and "ACDC - TNT" land on the same key.
pub fn file_key(text: &str) -> String {
    let n: String = text.nfkc().collect::<String>().to_lowercase();
    NOT_LETTER.replace_all(&n, "").into_owned()
}

/// Files in the lyrics folder named for this track, best match first:
/// "Artist - Title.ext" before "Title.ext". Read fresh on every lookup.
fn match_local_files(dir: &Path, title: &str, artist: &str, exts: &[&str]) -> Vec<String> {
    if title.is_empty() {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut by_key: HashMap<String, String> = HashMap::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(ext) = Path::new(&name)
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
        else {
            continue;
        };
        if !exts.contains(&ext.as_str()) {
            continue;
        }
        let stem = &name[..name.len() - ext.len()];
        let key = file_key(stem);
        if !key.is_empty() {
            by_key.entry(key).or_insert(name);
        }
    }
    let mut titles: Vec<String> = Vec::new();
    for t in [title.to_string(), clean_track_title(title)] {
        let k = file_key(&t);
        if !k.is_empty() && !titles.contains(&k) {
            titles.push(k);
        }
    }
    let artist_key = file_key(artist);
    let mut wanted: Vec<String> = Vec::new();
    if !artist_key.is_empty() {
        wanted.extend(titles.iter().map(|t| format!("{artist_key}{t}")));
    }
    wanted.extend(titles);
    let mut seen = HashSet::new();
    wanted
        .iter()
        .filter_map(|k| by_key.get(k).cloned())
        .filter(|n| seen.insert(n.clone()))
        .collect()
}

fn find_local_lyrics(dir: &Path, title: &str, artist: &str, duration_ms: f64) -> Option<Lyrics> {
    for name in match_local_files(dir, title, artist, &[".lrc"]) {
        let Ok(bytes) = std::fs::read(dir.join(&name)) else {
            continue;
        };
        let text = String::from_utf8_lossy(&bytes);
        let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
        let (lines, granularity) = parse_lrc(text, duration_ms);
        if lines.is_empty() {
            continue;
        }
        return Some(Lyrics {
            found: true,
            loading: false,
            source: "your lyrics folder".into(),
            file: Some(name),
            granularity: granularity.into(),
            lines,
        });
    }
    None
}

const MAX_COVER_BYTES: u64 = 8 * 1024 * 1024;

/// A cover image for this track from the lyrics folder, as a data URL.
pub fn find_local_cover(dir: &Path, title: &str, artist: &str) -> Option<LocalCover> {
    let types = [
        (".jpg", "image/jpeg"),
        (".jpeg", "image/jpeg"),
        (".png", "image/png"),
        (".webp", "image/webp"),
    ];
    let exts: Vec<&str> = types.iter().map(|t| t.0).collect();
    for name in match_local_files(dir, title, artist, &exts) {
        let file = dir.join(&name);
        let Ok(meta) = std::fs::metadata(&file) else {
            continue;
        };
        if meta.len() > MAX_COVER_BYTES {
            continue;
        }
        let lower = name.to_lowercase();
        let Some((_, mime)) = types.iter().find(|(ext, _)| lower.ends_with(ext)) else {
            continue;
        };
        let Ok(bytes) = std::fs::read(&file) else {
            continue;
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Some(LocalCover {
            file: name,
            data_url: format!("data:{mime};base64,{b64}"),
        });
    }
    None
}

fn truthy_str(v: &Value) -> bool {
    v.as_str().is_some_and(|s| !s.is_empty())
}

/// Pick the search result that is really this recording: it must have synced lyrics, and the one
/// whose length is closest to the playing track wins; anything more than 8 seconds off is rejected.
fn pick_best_match<'a>(
    list: &'a [Value],
    title: &str,
    artist: &str,
    duration_sec: Option<f64>,
) -> Option<&'a Value> {
    let want_title = norm(title);
    let want_artist = norm(artist).split(' ').next().unwrap_or("").to_string();
    let mut best = None;
    let mut best_score = f64::INFINITY;
    for item in list {
        if !truthy_str(&item["syncedLyrics"]) {
            continue;
        }
        let mut score = 0.0;
        let item_dur = item["duration"].as_f64().filter(|d| *d != 0.0);
        match (duration_sec, item_dur) {
            (Some(want), Some(have)) => {
                let diff = (have - want).abs();
                if diff > 8.0 {
                    continue;
                }
                score += diff * 10.0;
            }
            _ => score += 40.0,
        }
        if !want_artist.is_empty()
            && !norm(item["artistName"].as_str().unwrap_or("")).contains(&want_artist)
        {
            score += 60.0;
        }
        if !want_title.is_empty() && norm(item["trackName"].as_str().unwrap_or("")) != want_title {
            score += 15.0;
        }
        if score < best_score {
            best_score = score;
            best = Some(item);
        }
    }
    best
}

async fn fetch_json(
    client: &reqwest::Client,
    url: &str,
    params: &[(&str, String)],
) -> Option<Value> {
    let query = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(params)
        .finish();
    let res = client.get(format!("{url}?{query}")).send().await.ok()?;
    if !res.status().is_success() {
        return None;
    }
    res.json().await.ok()
}

pub async fn fetch_synced_lyrics(
    title: &str,
    artist: &str,
    album: &str,
    duration_ms: f64,
    local_dir: &Path,
) -> Lyrics {
    let key = format!("{}|{}", artist.to_lowercase(), title.to_lowercase());
    if title.is_empty() {
        return Lyrics::empty(false);
    }
    if let Some(local) = find_local_lyrics(local_dir, title, artist, duration_ms) {
        return local;
    }
    if let Some(hit) = CACHE.lock().ok().and_then(|c| c.get(&key).cloned()) {
        return hit;
    }

    let duration_sec = (duration_ms > 0.0)
        .then(|| js_round(duration_ms / 1000.0))
        .filter(|d| *d != 0.0);
    let cleaned = clean_track_title(title);
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(7))
        .user_agent("Liner/2.0 (https://github.com/beamhackco/Liner)")
        .build()
    {
        Ok(c) => c,
        Err(_) => return Lyrics::empty(false),
    };

    // 1. Exact match via /api/get
    let mut get_params = vec![("track_name", cleaned.clone())];
    if !artist.is_empty() {
        get_params.push(("artist_name", artist.to_string()));
    }
    if !album.is_empty() {
        get_params.push(("album_name", album.to_string()));
    }
    if let Some(d) = duration_sec {
        get_params.push(("duration", format!("{d}")));
    }
    let mut data = fetch_json(&client, "https://lrclib.net/api/get", &get_params).await;

    // 2. Fall back to /api/search when the exact match has no synced lyrics
    if !data
        .as_ref()
        .is_some_and(|d| truthy_str(&d["syncedLyrics"]))
    {
        let mut search_params = vec![("track_name", cleaned.clone())];
        if !artist.is_empty() {
            search_params.push(("artist_name", artist.to_string()));
        }
        if let Some(Value::Array(list)) =
            fetch_json(&client, "https://lrclib.net/api/search", &search_params).await
        {
            data = pick_best_match(&list, &cleaned, artist, duration_sec).cloned();
        }
    }

    let result = match data
        .as_ref()
        .and_then(|d| d["syncedLyrics"].as_str())
        .filter(|s| !s.is_empty())
    {
        Some(lrc) => {
            let (lines, granularity) = parse_lrc(lrc, duration_ms);
            Lyrics {
                found: !lines.is_empty(),
                loading: false,
                source: "LRCLIB".into(),
                file: None,
                granularity: granularity.into(),
                lines,
            }
        }
        None => Lyrics::empty(false),
    };
    if let Ok(mut c) = CACHE.lock() {
        c.insert(key, result.clone());
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamps() {
        assert_eq!(parse_timestamp("00", "12", Some("40")), 12400.0);
        assert_eq!(parse_timestamp("1", "02", Some("5")), 62500.0);
        assert_eq!(parse_timestamp("0", "00", Some("005")), 5.0);
        assert_eq!(parse_timestamp("0", "03", None), 3000.0);
    }

    #[test]
    fn line_synced_estimates_words() {
        let (lines, g) = parse_lrc("[00:12.40]Hello there world\n[00:16.10]Next line", 0.0);
        assert_eq!(g, "line-by-line");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].end_ms, 16060.0);
        assert_eq!(lines[0].words.len(), 3);
        assert_eq!(lines[0].words[0].start_ms, 12400.0);
        // last line with no duration: start + clamp(len*80, 1800, 6000)
        assert_eq!(lines[1].end_ms, 16100.0 + 1800.0);
    }

    #[test]
    fn enhanced_words() {
        let (lines, g) = parse_lrc(
            "[00:16.10]<00:16.10>Word <00:16.55>by <00:16.90>word <00:17.40>timing",
            0.0,
        );
        assert_eq!(g, "word-by-word");
        let w: Vec<_> = lines[0]
            .words
            .iter()
            .map(|w| (w.text.as_str(), w.start_ms, w.end_ms))
            .collect();
        assert_eq!(w[0], ("Word", 16100.0, 16550.0));
        assert_eq!(w[2], ("word", 16900.0, 17400.0));
        assert_eq!(w[3], ("timing", 17400.0, 17790.0));
        assert_eq!(lines[0].text, "Word by word timing");
    }

    #[test]
    fn repeated_stamps_and_sorting() {
        let (lines, _) = parse_lrc(
            "[00:20.00][00:05.00]Chorus\r\n[00:10.00]Verse\n[ar:Someone]\n",
            0.0,
        );
        let starts: Vec<f64> = lines.iter().map(|l| l.start_ms).collect();
        assert_eq!(starts, vec![5000.0, 10000.0, 20000.0]);
    }

    #[test]
    fn syllables() {
        assert_eq!(estimate_syllables("the"), 1);
        // Same as the JS original: vowel groups of up to two letters, ea-u-i-u.
        assert_eq!(estimate_syllables("beautiful"), 4);
        assert_eq!(estimate_syllables("loved"), 1);
        assert_eq!(estimate_syllables("ไทย"), 1);
    }

    #[test]
    fn titles_and_keys() {
        assert_eq!(
            clean_track_title("Song (feat. Someone) - Remastered 2011"),
            "Song"
        );
        assert_eq!(clean_track_title("Track [Explicit]"), "Track");
        assert_eq!(file_key("AC/DC - T.N.T."), file_key("ACDC - TNT"));
        assert_eq!(file_key("ศิลปิน - เพลง"), "ศิลปินเพลง");
        assert_eq!(norm("Beyoncé"), "beyonce");
    }

    #[test]
    fn best_match_prefers_close_duration() {
        let list: Vec<Value> = serde_json::from_str(
            r#"[{"syncedLyrics":"x","duration":250,"artistName":"A","trackName":"T"},
                {"syncedLyrics":"y","duration":201,"artistName":"A","trackName":"T"},
                {"syncedLyrics":"","duration":200,"artistName":"A","trackName":"T"}]"#,
        )
        .expect("json");
        let best = pick_best_match(&list, "T", "A", Some(200.0)).expect("match");
        assert_eq!(best["syncedLyrics"], "y");
    }
}
