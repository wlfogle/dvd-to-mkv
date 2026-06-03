#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};

use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

// ─── App state ────────────────────────────────────────────────────────────────

struct AppState {
    cancel_flag: Arc<AtomicBool>,
    /// PID of the running HandBrakeCLI child, for immediate kill on cancel.
    current_pid: Arc<Mutex<Option<u32>>>,
}

// ─── Shared types ─────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChapterInfo {
    pub number: u32,
    pub duration: String,      // "HH:MM:SS"
    pub duration_secs: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiscInfo {
    pub path: String,
    pub main_title: u32,
    pub chapters: Vec<ChapterInfo>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EpisodeEntry {
    pub disc_path: String,
    pub disc_title: u32,   // DVD title number (from DiscInfo.main_title)
    pub chapter: u32,
    pub season: u32,
    pub episode: u32,
    pub title: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ConversionConfig {
    pub episodes: Vec<EpisodeEntry>,
    pub output_dir: String,
    pub show_name: String,
    pub quality: f32,          // CRF value, e.g. 20.0
    /// If set, rsync each episode to this SSH target after encoding.
    /// Format: "user@host:/remote/path" or "tiamat:/mnt/hdd/media/tv"
    pub rsync_target: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct ProgressEvent {
    pub episode: u32,
    pub season: u32,
    pub title: String,
    pub percent: f32,
    pub fps: f32,
    pub eta: String,
    pub status: String,        // "starting" | "encoding" | "done" | "error" | "skipped"
}

#[derive(Debug, Serialize, Clone)]
pub struct DoneEvent {
    pub completed: u32,
    pub failed: u32,
    pub cancelled: bool,
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c => c,
        })
        .collect::<String>()
        .trim()
        .to_string()
}

/// Read from `reader` line-by-line, splitting on both `\r` and `\n`.
/// HandBrakeCLI uses `\r` to overwrite the progress line in a terminal.
fn for_each_line<R: Read, F: FnMut(String)>(reader: R, mut cb: F) {
    let mut buf: Vec<u8> = Vec::with_capacity(256);
    for byte in reader.bytes() {
        match byte {
            Ok(b'\r') | Ok(b'\n') => {
                if !buf.is_empty() {
                    cb(String::from_utf8_lossy(&buf).to_string());
                    buf.clear();
                }
            }
            Ok(b) => buf.push(b),
            Err(_) => break,
        }
    }
    if !buf.is_empty() {
        cb(String::from_utf8_lossy(&buf).to_string());
    }
}

/// Parse lsdvd -a -c output into a DiscInfo.
fn parse_lsdvd(path: &str, output: &str) -> Result<DiscInfo, String> {
    let longest_re = Regex::new(r"Longest track:\s*(\d+)").unwrap();
    let title_re   = Regex::new(r"^Title:\s*(\d+)").unwrap();
    let chapter_re = Regex::new(
        r"Chapter:\s*(\d+),\s*Length:\s*(\d{2}):(\d{2}):(\d{2})"
    ).unwrap();

    let main_title = longest_re.captures(output)
        .and_then(|c| c[1].parse::<u32>().ok())
        .unwrap_or(1);

    let mut current_title = 0u32;
    let mut chapters: Vec<ChapterInfo> = Vec::new();

    for line in output.lines() {
        if let Some(cap) = title_re.captures(line) {
            current_title = cap[1].parse().unwrap_or(0);
        }
        if current_title == main_title {
            if let Some(cap) = chapter_re.captures(line) {
                let num: u32 = cap[1].parse().unwrap_or(0);
                let h: f64   = cap[2].parse().unwrap_or(0.0);
                let m: f64   = cap[3].parse().unwrap_or(0.0);
                let s: f64   = cap[4].parse().unwrap_or(0.0);
                chapters.push(ChapterInfo {
                    number: num,
                    duration: format!(
                        "{:02}:{:02}:{:02}",
                        h as u32, m as u32, s as u32
                    ),
                    duration_secs: h * 3600.0 + m * 60.0 + s,
                });
            }
        }
    }

    if chapters.is_empty() {
        return Err(format!(
            "No chapters found in '{}'. Is this a valid DVD directory?",
            path
        ));
    }

    Ok(DiscInfo { path: path.to_string(), main_title, chapters })
}

/// Run the actual conversion loop (blocking – called from spawn_blocking).
fn run_conversion(
    config: ConversionConfig,
    app: AppHandle,
    cancel: Arc<AtomicBool>,
    pid_store: Arc<Mutex<Option<u32>>>,
) -> Result<(), String> {
    let progress_re = Regex::new(
        r"(\d+\.\d+)\s*%\s*\((\d+\.\d+)\s*fps.*?ETA\s+(\S+)\)"
    ).unwrap();

    let mut completed = 0u32;
    let mut failed    = 0u32;

    for entry in &config.episodes {
        // ── Cancellation check ──────────────────────────────────────────────
        if cancel.load(Ordering::SeqCst) {
            let _ = app.emit_all("conversion_done", DoneEvent {
                completed, failed, cancelled: true,
            });
            return Ok(());
        }

        // ── Build output path ────────────────────────────────────────────────
        let safe_show  = sanitize_filename(&config.show_name);
        let safe_title = sanitize_filename(&entry.title);
        let season_dir = format!("Season {:02}", entry.season);
        let filename   = format!(
            "{} - S{:02}E{:03} - {}.mkv",
            safe_show, entry.season, entry.episode, safe_title
        );

        let out_dir = PathBuf::from(&config.output_dir)
            .join(&safe_show)
            .join(&season_dir);

        if let Err(e) = std::fs::create_dir_all(&out_dir) {
            emit_progress(&app, entry, 0.0, 0.0, "", &format!("error: {}", e));
            failed += 1;
            continue;
        }

        let out_path = out_dir.join(&filename);

        // Skip if already done (resume support)
        if out_path.exists() {
            emit_progress(&app, entry, 100.0, 0.0, "", "skipped");
            completed += 1;
            continue;
        }

        // ── Notify frontend ──────────────────────────────────────────────────
        emit_progress(&app, entry, 0.0, 0.0, "calculating...", "starting");

        // ── Spawn HandBrakeCLI ───────────────────────────────────────────────
        let chapter_str  = format!("{}:{}", entry.chapter, entry.chapter);
        let quality_str  = format!("{:.1}", config.quality);
        let title_str    = entry.disc_title.to_string();
        let out_str      = out_path.to_string_lossy().to_string();

        let mut child = match Command::new("HandBrakeCLI")
            .args([
                "-i", &entry.disc_path,
                "-t", &title_str,
                "--chapters", &chapter_str,
                "--format", "av_mkv",
                "--all-audio",
                "--all-subtitles",
                "-e", "x264",
                "-q", &quality_str,
                "--encoder-preset", "medium",
                "-o", &out_str,
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
        {
            Ok(c)  => c,
            Err(e) => {
                emit_progress(&app, entry, 0.0, 0.0, "", &format!("error: {}", e));
                failed += 1;
                continue;
            }
        };

        // Store PID so cancel_conversion can kill immediately
        {
            let mut g = pid_store.lock().unwrap();
            *g = Some(child.id());
        }

        // ── Stream progress ──────────────────────────────────────────────────
        if let Some(stderr) = child.stderr.take() {
            let app2       = app.clone();
            let cancel2    = cancel.clone();
            let re2        = progress_re.clone();
            let ep         = entry.episode;
            let season     = entry.season;
            let title      = entry.title.clone();

            for_each_line(stderr, move |line| {
                if cancel2.load(Ordering::SeqCst) { return; }
                if let Some(cap) = re2.captures(&line) {
                    let pct: f32 = cap[1].parse().unwrap_or(0.0);
                    let fps: f32 = cap[2].parse().unwrap_or(0.0);
                    let eta      = cap[3].to_string();
                    let _ = app2.emit_all("conversion_progress", ProgressEvent {
                        episode: ep, season, title: title.clone(),
                        percent: pct, fps, eta,
                        status: "encoding".to_string(),
                    });
                }
            });
        }

        let exit_status = child.wait();

        // Clear stored PID
        { let mut g = pid_store.lock().unwrap(); *g = None; }

        // ── Post-process ─────────────────────────────────────────────────────
        if cancel.load(Ordering::SeqCst) {
            let _ = std::fs::remove_file(&out_path); // remove partial file
            let _ = app.emit_all("conversion_done", DoneEvent {
                completed, failed, cancelled: true,
            });
            return Ok(());
        }

        match exit_status {
            Ok(s) if s.success() => {
                // Optionally rsync to remote target (e.g. tiamat:/mnt/hdd/media/tv)
                if let Some(ref target) = config.rsync_target {
                    let remote_dir = format!("{}/{}/{}/",
                        target.trim_end_matches('/'),
                        sanitize_filename(&config.show_name),
                        format!("Season {:02}", entry.season),
                    );
                    emit_progress(&app, entry, 100.0, 0.0, "rsyncing...", "done");
                    let rsync_ok = Command::new("rsync")
                        .args(["-a", "--mkpath",
                            out_path.to_str().unwrap_or(""),
                            &remote_dir,
                        ])
                        .status()
                        .map(|s| s.success())
                        .unwrap_or(false);
                    if rsync_ok {
                        // Remove local copy after successful rsync
                        let _ = std::fs::remove_file(&out_path);
                    }
                }
                completed += 1;
                emit_progress(&app, entry, 100.0, 0.0, "", "done");
            }
            _ => {
                failed += 1;
                let _ = std::fs::remove_file(&out_path); // remove partial
                emit_progress(&app, entry, 0.0, 0.0, "", "error");
            }
        }
    }

    let _ = app.emit_all("conversion_done", DoneEvent {
        completed, failed, cancelled: false,
    });
    Ok(())
}

#[inline]
fn emit_progress(app: &AppHandle, e: &EpisodeEntry, pct: f32, fps: f32, eta: &str, status: &str) {
    let _ = app.emit_all("conversion_progress", ProgressEvent {
        episode: e.episode,
        season: e.season,
        title: e.title.clone(),
        percent: pct,
        fps,
        eta: eta.to_string(),
        status: status.to_string(),
    });
}

// ─── Tauri commands ───────────────────────────────────────────────────────────

/// Scan a DVD directory and return chapter information from the main title.
#[tauri::command]
fn scan_disc(path: String) -> Result<DiscInfo, String> {
    let out = Command::new("lsdvd")
        .args(["-a", "-c", &path])
        .output()
        .map_err(|e| format!(
            "lsdvd failed: {}. Install with: sudo nala install lsdvd",
            e
        ))?;

    if !out.status.success() {
        return Err(format!(
            "lsdvd error: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    parse_lsdvd(&path, &String::from_utf8_lossy(&out.stdout))
}

/// Start converting all episodes in the config. Runs on a blocking thread
/// and streams progress events to the frontend.
#[tauri::command]
async fn convert(
    config: ConversionConfig,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // Check deps before starting
    Command::new("HandBrakeCLI")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|_| {
            "HandBrakeCLI not found. Install with: sudo nala install handbrake-cli".to_string()
        })?;

    let cancel    = state.cancel_flag.clone();
    let pid_store = state.current_pid.clone();
    cancel.store(false, Ordering::SeqCst);

    tauri::async_runtime::spawn_blocking(move || {
        run_conversion(config, app, cancel, pid_store)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Cancel the running conversion immediately (kills the current HandBrakeCLI process).
#[tauri::command]
fn cancel_conversion(state: State<'_, AppState>) {
    state.cancel_flag.store(true, Ordering::SeqCst);
    if let Ok(g) = state.current_pid.lock() {
        if let Some(pid) = *g {
            let _ = Command::new("kill")
                .args(["-9", &pid.to_string()])
                .output();
        }
    }
}

// ─── Entry point ──────────────────────────────────────────────────────────────

fn main() {
    tauri::Builder::default()
        .manage(AppState {
            cancel_flag: Arc::new(AtomicBool::new(false)),
            current_pid: Arc::new(Mutex::new(None)),
        })
        .invoke_handler(tauri::generate_handler![
            scan_disc,
            convert,
            cancel_conversion,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
