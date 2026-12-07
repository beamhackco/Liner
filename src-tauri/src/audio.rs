//! Listens to what the speakers play (WASAPI loopback on the default output, never the mic) and
//! turns it into ~31 frames a second of level, bass and beats for the rim light.
//! Port of the .NET helper's `AudioLoopbackMonitor.cs`.

use serde::Serialize;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioFrame {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub level: f64,
    pub bass: f64,
    pub beat: bool,
    pub beat_strength: f64,
    pub active: bool,
}

fn round3(x: f64) -> f64 {
    // .NET Math.Round(x, 3) rounds half to even; at 3 decimals the difference never shows.
    (x * 1000.0).round() / 1000.0
}

const HISTORY: usize = 44; // ~1.4 s at ~31 Hz

/// Beat detection and adaptive gain, fed one block of RMS values per tick.
pub struct Analyzer {
    bass_history: [f64; HISTORY],
    h_idx: usize,
    peak_ref: f64,
    smooth_level: f64,
    smooth_bass: f64,
    last_beat_ms: i64,
    silent_ticks: u32,
    was_active: bool,
}

impl Default for Analyzer {
    fn default() -> Self {
        Self {
            bass_history: [0.0; HISTORY],
            h_idx: 0,
            peak_ref: 0.08,
            smooth_level: 0.0,
            smooth_bass: 0.0,
            last_beat_ms: 0,
            silent_ticks: 0,
            was_active: false,
        }
    }
}

impl Analyzer {
    /// One tick: RMS of the full signal and of the 150 Hz low-passed signal. Returns the frame to
    /// send, if any (nothing while it stays silent).
    pub fn tick(&mut self, raw_full: f64, raw_bass: f64, now_ms: i64) -> Option<AudioFrame> {
        // Adaptive auto-gain so quiet and loud tracks both pulse expressively
        let instant_max = raw_full.max(raw_bass * 1.15);
        if instant_max > self.peak_ref {
            self.peak_ref = self.peak_ref * 0.72 + instant_max * 0.28;
        } else {
            self.peak_ref = (self.peak_ref * 0.994).max(0.045);
        }
        let norm_level = (raw_full / self.peak_ref).clamp(0.0, 1.0);
        let norm_bass = (raw_bass * 1.15 / self.peak_ref).clamp(0.0, 1.0);

        let bass_avg = self.bass_history.iter().sum::<f64>() / HISTORY as f64;
        self.bass_history[self.h_idx] = raw_bass;
        self.h_idx = (self.h_idx + 1) % HISTORY;

        let mut beat = false;
        let mut beat_strength = 0.0;
        if raw_bass > 0.012
            && bass_avg > 0.004
            && raw_bass > bass_avg * 1.38
            && now_ms - self.last_beat_ms >= 210
        {
            beat = true;
            self.last_beat_ms = now_ms;
            beat_strength = ((raw_bass / bass_avg.max(0.001) - 1.15) / 1.1).clamp(0.25, 1.0);
        }

        self.smooth_level = self.smooth_level * 0.55 + norm_level * 0.45;
        self.smooth_bass = self.smooth_bass * 0.48 + norm_bass * 0.52;

        let audible = raw_full > 0.002 || self.smooth_level > 0.015;
        if audible {
            self.silent_ticks = 0;
            self.was_active = true;
            return Some(AudioFrame {
                kind: "audio",
                level: round3(self.smooth_level),
                bass: round3(self.smooth_bass),
                beat,
                beat_strength: round3(beat_strength),
                active: true,
            });
        }
        if !self.was_active {
            return None;
        }
        self.silent_ticks += 1;
        if self.silent_ticks >= 12 {
            self.was_active = false;
            self.smooth_level = 0.0;
            self.smooth_bass = 0.0;
            return Some(AudioFrame {
                kind: "audio",
                level: 0.0,
                bass: 0.0,
                beat: false,
                beat_strength: 0.0,
                active: false,
            });
        }
        self.smooth_level *= 0.72;
        self.smooth_bass *= 0.72;
        Some(AudioFrame {
            kind: "audio",
            level: round3(self.smooth_level),
            bass: round3(self.smooth_bass),
            beat: false,
            beat_strength: 0.0,
            active: true,
        })
    }
}

/// Starts the loopback thread; it reconnects by itself when the output device changes.
pub fn spawn(on_frame: impl Fn(AudioFrame) + Send + 'static) {
    std::thread::Builder::new()
        .name("audio-loopback".into())
        .spawn(move || imp::run(on_frame))
        .expect("audio thread starts");
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::time::{Duration, Instant};
    use windows::core::GUID;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    const WAVE_FORMAT_PCM: u16 = 1;
    const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
    const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
    const SUBTYPE_FLOAT: GUID = GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
    const SUBTYPE_PCM: GUID = GUID::from_u128(0x00000001_0000_0010_8000_00aa00389b71);

    pub fn run(on_frame: impl Fn(AudioFrame)) {
        // SAFETY: initialises COM (MTA) for this thread only.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let started = Instant::now();
        loop {
            // Device switched, unplugged, or audio service restarted: retry quietly.
            let _ = capture(&on_frame, started);
            std::thread::sleep(Duration::from_millis(1500));
        }
    }

    /// Frees the mix format COM gave us, whichever way capture() leaves.
    struct MixFormat(*mut WAVEFORMATEX);
    impl Drop for MixFormat {
        fn drop(&mut self) {
            // SAFETY: the pointer came from IAudioClient::GetMixFormat, which COM allocated.
            unsafe { CoTaskMemFree(Some(self.0 as *const _)) }
        }
    }

    fn capture(on_frame: &impl Fn(AudioFrame), started: Instant) -> windows::core::Result<()> {
        // SAFETY: plain COM calls on interfaces this function owns; every pointer read below is
        // checked against what WASAPI reports (format, frame count) before it is dereferenced.
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)?;
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
            let mix = MixFormat(client.GetMixFormat()?);
            let fmt = std::ptr::read_unaligned(mix.0);

            let mut is_float = fmt.wFormatTag == WAVE_FORMAT_IEEE_FLOAT;
            let mut is_pcm16 = fmt.wFormatTag == WAVE_FORMAT_PCM && fmt.wBitsPerSample == 16;
            if fmt.wFormatTag == WAVE_FORMAT_EXTENSIBLE && fmt.cbSize >= 22 {
                let sub = std::ptr::read_unaligned((mix.0 as *const u8).add(24) as *const GUID);
                if sub == SUBTYPE_FLOAT {
                    is_float = true;
                } else if sub == SUBTYPE_PCM && fmt.wBitsPerSample == 16 {
                    is_pcm16 = true;
                }
            }
            if !is_float && !is_pcm16 {
                return Ok(());
            }
            let channels = usize::from(fmt.nChannels.max(1));
            let sample_rate = f64::from(fmt.nSamplesPerSec.max(8000));
            let bytes_per_sample = usize::from((fmt.wBitsPerSample / 8).max(2));
            let stride = channels * bytes_per_sample;

            // 100 ms shared-mode loopback buffer
            client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK,
                1_000_000,
                0,
                mix.0,
                None,
            )?;
            let capture: IAudioCaptureClient = client.GetService()?;
            client.Start()?;

            let lp_alpha = 1.0 - (-2.0 * std::f64::consts::PI * 150.0 / sample_rate).exp();
            let mut lp_state = 0.0f64;
            let mut analyzer = Analyzer::default();

            let result = (|| -> windows::core::Result<()> {
                loop {
                    std::thread::sleep(Duration::from_millis(32)); // ~31 Hz telemetry
                    let mut sum_full = 0.0f64;
                    let mut sum_bass = 0.0f64;
                    let mut total = 0usize;
                    loop {
                        if capture.GetNextPacketSize()? == 0 {
                            break;
                        }
                        let mut data: *mut u8 = std::ptr::null_mut();
                        let mut frames = 0u32;
                        let mut flags = 0u32;
                        capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                        let silent =
                            flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 || data.is_null();
                        if !silent && frames > 0 {
                            let count = frames as usize;
                            let bytes = std::slice::from_raw_parts(data, count * stride);
                            for frame in bytes.chunks_exact(stride) {
                                let mono = if is_float {
                                    let a = f32::from_le_bytes([
                                        frame[0], frame[1], frame[2], frame[3],
                                    ]);
                                    if channels >= 2 {
                                        let b = f32::from_le_bytes([
                                            frame[4], frame[5], frame[6], frame[7],
                                        ]);
                                        0.5 * (a + b)
                                    } else {
                                        a
                                    }
                                } else {
                                    let a = f32::from(i16::from_le_bytes([frame[0], frame[1]]));
                                    if channels >= 2 {
                                        let b = f32::from(i16::from_le_bytes([frame[2], frame[3]]));
                                        0.5 * (a + b) / 32768.0
                                    } else {
                                        a / 32768.0
                                    }
                                };
                                let mono = f64::from(mono);
                                lp_state += lp_alpha * (mono - lp_state);
                                sum_full += mono * mono;
                                sum_bass += lp_state * lp_state;
                            }
                            total += count;
                        }
                        capture.ReleaseBuffer(frames)?;
                    }
                    let raw_full = if total > 0 {
                        (sum_full / total as f64).sqrt()
                    } else {
                        0.0
                    };
                    let raw_bass = if total > 0 {
                        (sum_bass / total as f64).sqrt()
                    } else {
                        0.0
                    };
                    let now_ms = started.elapsed().as_millis() as i64 + 1_000_000;
                    if let Some(frame) = analyzer.tick(raw_full, raw_bass, now_ms) {
                        on_frame(frame);
                    }
                }
            })();
            let _ = client.Stop();
            result
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn run(_on_frame: impl Fn(AudioFrame)) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_sends_nothing() {
        let mut a = Analyzer::default();
        assert!(a.tick(0.0, 0.0, 1000).is_none());
    }

    #[test]
    fn sound_then_fade_out() {
        let mut a = Analyzer::default();
        let f = a.tick(0.1, 0.05, 1000).expect("frame");
        assert!(f.active && f.level > 0.0);
        // The level decays for a few ticks, then 12 quiet ticks end with an inactive frame.
        let frames: Vec<AudioFrame> = (0..40)
            .filter_map(|i| a.tick(0.0, 0.0, 2000 + i * 32))
            .collect();
        let end = frames.last().expect("fade frames");
        assert!(!end.active);
        assert!(frames[..frames.len() - 1].iter().all(|f| f.active));
        assert!(a.tick(0.0, 0.0, 9000).is_none());
    }

    #[test]
    fn bass_spike_is_a_beat() {
        let mut a = Analyzer::default();
        for i in 0..44 {
            a.tick(0.05, 0.02, 1000 + i * 32);
        }
        let f = a.tick(0.2, 0.08, 5000).expect("frame");
        assert!(f.beat && f.beat_strength >= 0.25);
    }
}
