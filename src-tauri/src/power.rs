//! Keeping the display awake while music plays, and how long the user has been idle.

use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};

static AWAKE: OnceLock<Mutex<Sender<bool>>> = OnceLock::new();

/// Turns "keep the display on" on or off. The request lives on one thread of its own, because
/// Windows ties it to the thread that made it (like Electron's powerSaveBlocker).
pub fn keep_display_awake(on: bool) {
    let sender = AWAKE.get_or_init(|| {
        let (tx, rx) = channel::<bool>();
        std::thread::Builder::new()
            .name("keep-awake".into())
            .spawn(move || {
                let mut current = false;
                while let Ok(want) = rx.recv() {
                    if want != current {
                        imp::set(want);
                        current = want;
                    }
                }
                imp::set(false);
            })
            .expect("keep-awake thread starts");
        Mutex::new(tx)
    });
    if let Ok(tx) = sender.lock() {
        let _ = tx.send(on);
    }
}

/// Seconds since the last keyboard or mouse input anywhere on the system.
pub fn system_idle_seconds() -> u64 {
    imp::idle_seconds()
}

#[cfg(windows)]
mod imp {
    use windows::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED,
    };
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    pub fn set(on: bool) {
        let flags = if on {
            ES_CONTINUOUS | ES_DISPLAY_REQUIRED
        } else {
            ES_CONTINUOUS
        };
        // SAFETY: plain Win32 call with flag constants; affects only the calling thread.
        unsafe {
            SetThreadExecutionState(flags);
        }
    }

    pub fn idle_seconds() -> u64 {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // SAFETY: `info` is a valid, correctly sized LASTINPUTINFO on our stack.
        let ok = unsafe { GetLastInputInfo(&mut info) }.as_bool();
        if !ok {
            return 0;
        }
        // SAFETY: no arguments; reads the system tick counter.
        let now = unsafe { GetTickCount() };
        u64::from(now.wrapping_sub(info.dwTime)) / 1000
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn set(_on: bool) {}
    pub fn idle_seconds() -> u64 {
        0
    }
}
