#!/usr/bin/env bash
# DVD → MKV Converter launcher
# Runs the pre-built release binary if available, otherwise launches via cargo tauri dev.

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BINARY="$APP_DIR/src-tauri/target/release/dvd-to-mkv"

if [ -x "$BINARY" ]; then
    exec "$BINARY"
else
    cd "$APP_DIR"
    exec cargo tauri dev
fi
