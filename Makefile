.PHONY: dev build deps check

# Run in development mode (hot-reload frontend, debug Rust)
dev:
	cargo tauri dev

# Build optimised release binary + AppImage
build:
	cargo tauri build

# Install/verify system dependencies and Tauri CLI
deps:
	@echo "==> Checking system dependencies..."
	@which lsdvd       || (echo "Installing lsdvd..."        && sudo nala install -y lsdvd)
	@which HandBrakeCLI || (echo "Installing handbrake-cli..." && sudo nala install -y handbrake-cli)
	@echo "==> Checking Rust / Cargo..."
	@which cargo || (echo "ERROR: Install Rust from https://rustup.rs" && exit 1)
	@echo "==> Checking Tauri CLI..."
	@cargo tauri --version 2>/dev/null || cargo install tauri-cli --version "^1" --locked
	@echo "==> All dependencies satisfied."

# Verify the Rust code compiles (no run)
check:
	cargo check --manifest-path src-tauri/Cargo.toml
