#!/usr/bin/env bash
# ============================================================================
# Sporos Viewport — Zero-Dependency Internet Installer (macOS & Linux)
#
# One-line install:
#   curl -fsSL https://raw.githubusercontent.com/yargnad/Sporos/main/install.sh | bash
#
# Custom archive / local testing / uninstall:
#   bash install.sh --source /path/to/sporos-viewport.zip
#   bash install.sh --prefix /tmp/sporos-test --port 41730
#   bash install.sh --uninstall
# ============================================================================
set -euo pipefail

APP_NAME="Sporos Viewport"
APP_SLUG="sporos-viewport"
APP_VERSION="0.7.0"
REPO="${SPOROS_REPO:-yargnad/Sporos}"
REF="${SPOROS_REF:-main}"
ARCHIVE_SOURCE="${SPOROS_ARCHIVE_URL:-https://github.com/${REPO}/releases/latest/download/sporos-viewport.zip}"
FALLBACK_ARCHIVE_URL="https://github.com/${REPO}/archive/refs/heads/${REF}.zip"
DEFAULT_PORT="${SPOROS_PORT:-41730}"
OS="$(uname -s)"
ARCH="$(uname -m)"

UNINSTALL=0
CUSTOM_PREFIX=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --source)
      ARCHIVE_SOURCE="${2:?Missing value for --source}"
      shift 2
      ;;
    --prefix)
      CUSTOM_PREFIX="${2:?Missing value for --prefix}"
      shift 2
      ;;
    --port)
      DEFAULT_PORT="${2:?Missing value for --port}"
      shift 2
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    -h|--help)
      cat <<EOF
Sporos Viewport Installer v${APP_VERSION} (macOS & Linux — Zero Dependencies)

Options:
  --source <url|file>   Install from a specific .zip URL or local .zip archive
  --prefix <dir>        Custom installation directory
  --port <port>         Default local viewport port (default: 41730)
  --uninstall           Remove Sporos Viewport cleanly
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

log() { printf "\033[1;33m[sporos]\033[0m %s\n" "$*"; }
ok()  { printf "\033[1;32m[sporos]\033[0m %s\n" "$*"; }
err() { printf "\033[1;31m[sporos]\033[0m %s\n" "$*" >&2; }

if [[ "$OS" == "Darwin" ]]; then
  INSTALL_ROOT="${CUSTOM_PREFIX:-$HOME/Applications/Sporos Viewport.app/Contents/Resources}"
  APP_BUNDLE="${CUSTOM_PREFIX:+$CUSTOM_PREFIX/Sporos Viewport.app}"
  APP_BUNDLE="${APP_BUNDLE:-$HOME/Applications/Sporos Viewport.app}"
  BIN_DIR="${CUSTOM_PREFIX:+$CUSTOM_PREFIX/bin}"
  BIN_DIR="${BIN_DIR:-$HOME/.local/bin}"
elif [[ "$OS" == "Linux" ]]; then
  INSTALL_ROOT="${CUSTOM_PREFIX:-$HOME/.local/share/$APP_SLUG}"
  BIN_DIR="${CUSTOM_PREFIX:+$CUSTOM_PREFIX/bin}"
  BIN_DIR="${BIN_DIR:-$HOME/.local/bin}"
  DESKTOP_DIR="${CUSTOM_PREFIX:+$CUSTOM_PREFIX/applications}"
  DESKTOP_DIR="${DESKTOP_DIR:-$HOME/.local/share/applications}"
else
  err "Unsupported OS: $OS (use install.ps1 on Windows)"
  exit 1
fi

if [[ "$UNINSTALL" -eq 1 ]]; then
  log "Uninstalling $APP_NAME..."
  rm -rf "$INSTALL_ROOT"
  rm -f "$BIN_DIR/$APP_SLUG" "$BIN_DIR/sporos"
  if [[ "$OS" == "Darwin" ]]; then
    rm -rf "$APP_BUNDLE"
  else
    rm -f "$DESKTOP_DIR/$APP_SLUG.desktop"
  fi
  ok "$APP_NAME has been uninstalled."
  exit 0
fi

log "Installing $APP_NAME v${APP_VERSION} ($OS / $ARCH) — zero build tools required..."

# --- 1. Check lightweight runtime for serving local ES modules ---
if ! command -v python3 >/dev/null 2>&1 && ! command -v ruby >/dev/null 2>&1 && ! command -v node >/dev/null 2>&1; then
  err "Need at least one stock local runtime (python3, ruby, or node) to serve ES modules locally."
  err "Or use the online/offline PWA directly at: https://yargnad.github.io/Sporos/"
  exit 1
fi

# --- 2. Download or copy archive ---
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

ARCHIVE_FILE="$WORK_DIR/sporos.zip"
if [[ -f "$ARCHIVE_SOURCE" ]]; then
  log "Using local archive: $ARCHIVE_SOURCE"
  cp "$ARCHIVE_SOURCE" "$ARCHIVE_FILE"
else
  log "Downloading $ARCHIVE_SOURCE ..."
  if ! curl -fsSL "$ARCHIVE_SOURCE" -o "$ARCHIVE_FILE"; then
    log "Release archive unavailable; falling back to repository archive $FALLBACK_ARCHIVE_URL ..."
    curl -fsSL "$FALLBACK_ARCHIVE_URL" -o "$ARCHIVE_FILE"
  fi
fi

SRC_EXTRACT="$WORK_DIR/src"
mkdir -p "$SRC_EXTRACT"
if command -v unzip >/dev/null 2>&1; then
  unzip -q "$ARCHIVE_FILE" -d "$SRC_EXTRACT"
elif command -v ditto >/dev/null 2>&1; then
  ditto -x -k "$ARCHIVE_FILE" "$SRC_EXTRACT"
elif command -v python3 >/dev/null 2>&1; then
  python3 -m zipfile -e "$ARCHIVE_FILE" "$SRC_EXTRACT"
else
  err "No unzip / ditto / python3 found to extract archive."
  exit 1
fi

# Locate viewport/ directory (either directly in release archive or inside repo root)
VIEWPORT_SRC="$(find "$SRC_EXTRACT" -maxdepth 3 -type f -name "index.html" -path "*/viewport/index.html" | head -n 1 | xargs -r dirname || true)"
if [[ -z "$VIEWPORT_SRC" ]]; then
  # Support flat viewport-only release zip where index.html is at archive root
  VIEWPORT_SRC="$(find "$SRC_EXTRACT" -maxdepth 2 -type f -name "manifest.webmanifest" | head -n 1 | xargs -r dirname || true)"
fi
if [[ -z "$VIEWPORT_SRC" || ! -f "$VIEWPORT_SRC/index.html" ]]; then
  err "Could not locate Sporos Viewport (index.html) inside downloaded archive."
  exit 1
fi

SRC_ROOT="$(dirname "$VIEWPORT_SRC")"
log "Extracted Sporos Viewport from $VIEWPORT_SRC"

# --- 3. Stage files into installation prefix ---
log "Installing files to $INSTALL_ROOT ..."
rm -rf "$INSTALL_ROOT/viewport"
mkdir -p "$INSTALL_ROOT/viewport" "$BIN_DIR"
cp -R "$VIEWPORT_SRC/." "$INSTALL_ROOT/viewport/"

# Optional CLI & spec files (when archive includes full repository)
if [[ -d "$SRC_ROOT/cli" && -d "$SRC_ROOT/lib" ]]; then
  rm -rf "$INSTALL_ROOT/cli" "$INSTALL_ROOT/lib" "$INSTALL_ROOT/spec"
  mkdir -p "$INSTALL_ROOT/cli" "$INSTALL_ROOT/lib"
  cp -R "$SRC_ROOT/cli/." "$INSTALL_ROOT/cli/"
  cp -R "$SRC_ROOT/lib/." "$INSTALL_ROOT/lib/"
  [[ -d "$SRC_ROOT/spec" ]] && mkdir -p "$INSTALL_ROOT/spec" && cp -R "$SRC_ROOT/spec/." "$INSTALL_ROOT/spec/"
  cat > "$BIN_DIR/sporos" <<EOF
#!/usr/bin/env bash
if ! command -v node >/dev/null 2>&1; then
  echo "The 'sporos' authoring CLI requires Node.js 20+. (The Sporos Viewport app itself needs NO Node.js!)" >&2
  exit 1
fi
exec node "$INSTALL_ROOT/cli/sporos.mjs" "\$@"
EOF
  chmod +x "$BIN_DIR/sporos"
fi

# --- 4. Write zero-dependency local server & browser launcher ---
cat > "$BIN_DIR/$APP_SLUG" <<EOF
#!/usr/bin/env bash
set -euo pipefail

VIEWPORT_DIR="$INSTALL_ROOT/viewport"
PORT="\${SPOROS_PORT:-$DEFAULT_PORT}"
OPEN_BROWSER=1

while [[ \$# -gt 0 ]]; do
  case "\$1" in
    --port)
      PORT="\${2:?Missing port number}"
      shift 2
      ;;
    --no-open)
      OPEN_BROWSER=0
      shift
      ;;
    -h|--help)
      cat <<USAGE
Sporos Viewport v${APP_VERSION} — Offline-First Post-Quantum .sporos Viewer

Usage:
  sporos-viewport [--port <port>] [--no-open]

Environment:
  SPOROS_PORT   Override default local port (default: $DEFAULT_PORT)
USAGE
      exit 0
      ;;
    *)
      shift
      ;;
  esac
done

URL="http://127.0.0.1:\${PORT}/"

open_url() {
  [[ "\$OPEN_BROWSER" -eq 0 ]] && return 0
  if command -v open >/dev/null 2>&1; then
    open "\$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "\$URL" >/dev/null 2>&1 || true
  fi
}

# If an instance is already listening on this port, just open the browser to it!
if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "\${URL}version.json" >/dev/null 2>&1; then
  echo "[sporos] Sporos Viewport is already running at \$URL"
  open_url
  exit 0
fi

echo "[sporos] Serving Sporos Viewport at \$URL (Ctrl+C to stop)"
(
  sleep 0.6
  open_url
) &

if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "\$PORT" --bind 127.0.0.1 --directory "\$VIEWPORT_DIR"
elif command -v ruby >/dev/null 2>&1; then
  exec ruby -run -e httpd "\$VIEWPORT_DIR" -b 127.0.0.1 -p "\$PORT"
elif command -v node >/dev/null 2>&1; then
  exec node -e '
    const http = require("http"), fs = require("fs"), path = require("path");
    const root = process.argv[1], port = Number(process.argv[2]);
    const mime = { ".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".webmanifest":"application/manifest+json",".svg":"image/svg+xml",".png":"image/png",".ico":"image/x-icon",".sporos":"application/zip" };
    http.createServer((req, res) => {
      const clean = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = clean === "/" ? "index.html" : clean.replace(/^\/+/, "");
      const file = path.resolve(root, rel);
      if (!file.startsWith(path.resolve(root)) || !fs.existsSync(file)) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(file).pipe(res);
    }).listen(port, "127.0.0.1");
  ' "\$VIEWPORT_DIR" "\$PORT"
else
  echo "[sporos] Error: python3, ruby, or node is required to launch the local viewport server." >&2
  exit 1
fi
EOF
chmod +x "$BIN_DIR/$APP_SLUG"

# --- 5. Platform Desktop Integration ---
if [[ "$OS" == "Darwin" ]]; then
  mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources"
  if [[ -f "$INSTALL_ROOT/viewport/icon-512.png" ]] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
    ICONSET="$WORK_DIR/AppIcon.iconset"
    mkdir -p "$ICONSET"
    for sz in 16 32 64 128 256 512; do
      sips -z "$sz" "$sz" "$INSTALL_ROOT/viewport/icon-512.png" --out "$ICONSET/icon_${sz}x${sz}.png" >/dev/null 2>&1 || true
    done
    cp "$ICONSET/icon_32x32.png" "$ICONSET/icon_16x16@2x.png" 2>/dev/null || true
    cp "$ICONSET/icon_64x64.png" "$ICONSET/icon_32x32@2x.png" 2>/dev/null || true
    cp "$ICONSET/icon_256x256.png" "$ICONSET/icon_128x128@2x.png" 2>/dev/null || true
    cp "$ICONSET/icon_512x512.png" "$ICONSET/icon_256x256@2x.png" 2>/dev/null || true
    iconutil -c icns "$ICONSET" -o "$APP_BUNDLE/Contents/Resources/AppIcon.icns" 2>/dev/null || true
  fi
  cat > "$APP_BUNDLE/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Sporos Viewport</string>
  <key>CFBundleDisplayName</key><string>Sporos Viewport</string>
  <key>CFBundleIdentifier</key><string>org.sporos.viewport</string>
  <key>CFBundleVersion</key><string>${APP_VERSION}</string>
  <key>CFBundleShortVersionString</key><string>${APP_VERSION}</string>
  <key>CFBundleExecutable</key><string>sporos-launcher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>Sporos Knowledge Bundle</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>CFBundleTypeExtensions</key>
      <array><string>sporos</string></array>
    </dict>
  </array>
</dict>
</plist>
EOF
  cat > "$APP_BUNDLE/Contents/MacOS/sporos-launcher" <<EOF
#!/usr/bin/env bash
exec "$BIN_DIR/$APP_SLUG" --port "$DEFAULT_PORT"
EOF
  chmod +x "$APP_BUNDLE/Contents/MacOS/sporos-launcher"
  ok "Created macOS application bundle: $APP_BUNDLE"
else
  mkdir -p "$DESKTOP_DIR"
  LINUX_ICON="$INSTALL_ROOT/viewport/icon.svg"
  [[ -f "$INSTALL_ROOT/viewport/icon-512.png" ]] && LINUX_ICON="$INSTALL_ROOT/viewport/icon-512.png"
  cat > "$DESKTOP_DIR/$APP_SLUG.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Sporos Viewport
Comment=Post-Quantum Tamper-Evident Offline Viewer for .sporos Knowledge Bundles
Exec=$BIN_DIR/$APP_SLUG
Icon=$LINUX_ICON
Terminal=false
Categories=Education;Science;Office;
EOF
  ok "Created Linux desktop entry: $DESKTOP_DIR/$APP_SLUG.desktop"
fi

echo ""
ok "============================================================"
ok " Sporos Viewport v${APP_VERSION} installed successfully!"
ok "============================================================"
echo "  Launch CLI  : $BIN_DIR/$APP_SLUG"
if [[ "$OS" == "Darwin" ]]; then
  echo "  macOS App   : $APP_BUNDLE"
else
  echo "  App Menu    : $DESKTOP_DIR/$APP_SLUG.desktop"
fi
echo "  Online PWA  : https://yargnad.github.io/Sporos/"
echo "  Uninstall   : curl -fsSL https://raw.githubusercontent.com/${REPO}/${REF}/install.sh | bash -s -- --uninstall"
if [[ ":$PATH:" != *":$BIN_DIR:"* ]]; then
  echo ""
  echo "  Tip: Add $BIN_DIR to your PATH (e.g. export PATH=\"$BIN_DIR:\$PATH\")"
fi
