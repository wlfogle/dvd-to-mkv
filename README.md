# DVD → MKV Converter

A Tauri/Rust GUI app that converts DVD chapter-per-episode discs into properly
named MKV files organised by season/episode, ready for Jellyfin/Plex.

## Features

- Add multiple disc directories (D1, D2, …) — scans chapters via `lsdvd`
- Built-in episode preset for **Mr. Magoo (1960)** — all 130 titles from TheTVDB
- Import any show's episode list from CSV (`episode_number,Title`)
- Fully editable mapping table — override any episode number or title inline
- Converts with **HandBrakeCLI**: x264, all audio tracks, all subtitle tracks
- Adjustable CRF quality slider (16–30)
- Real-time per-episode progress bars with FPS + ETA
- Cancel mid-conversion — partial files are cleaned up automatically
- Resume support — already-completed episodes are skipped

## Output format (Plex/Jellyfin compatible)

```
<OutputDir>/
  Mr. Magoo/
    Season 01/
      Mr. Magoo - S01E001 - Military Magoo.mkv
      Mr. Magoo - S01E002 - Magoo's Bear.mkv
      ...
```

## Dependencies

| Tool | Install |
|------|---------|
| `lsdvd` | `sudo nala install lsdvd` |
| `HandBrakeCLI` | `sudo nala install handbrake-cli` |
| Rust (stable ≥ 1.70) | https://rustup.rs |
| Tauri CLI v1 | `cargo install tauri-cli --version "^1" --locked` |
| libwebkit2gtk | `sudo nala install libwebkit2gtk-4.0-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev` |

Run `make deps` to check/install all at once.

## Build & run

```bash
# First time: install all deps
make deps

# Development (debug, hot-reload)
make dev

# Release build → binary + AppImage
make build
# Binary: src-tauri/target/release/dvd-to-mkv
# AppImage: src-tauri/target/release/bundle/appimage/*.AppImage
```

## CSV import format

```csv
1,Military Magoo
2,Magoo's Bear
3,Mis-Guided Missile
```

## Usage

1. Click **+ Add Disc** → select the folder containing `VIDEO_TS/` (e.g. `D1/`)
2. Repeat for each disc — episode table auto-populates
3. Preset is pre-set to *Mr. Magoo (1960)*; click **Apply Preset** to fill titles
4. Set **Output Directory**
5. Adjust quality if desired (CRF 20 is a good default for 1960s cartoons)
6. Click **▶ Start Conversion**
