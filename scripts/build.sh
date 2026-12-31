#!/usr/bin/env bash
# ===========================================================================
#  One-shot build for the ESP32-S3 IoT fan controller + embedded dashboard.
#
#    ./build.sh              toolchain check -> frontend -> embed -> compile
#    ./build.sh --upload     ... then flash to the board
#    ./build.sh --monitor    ... then open the serial monitor
#    ./build.sh --all        upload + monitor
#    ./build.sh --raw        embed assets uncompressed (bigger, easier to debug)
#    ./build.sh --no-deps    skip the arduino-cli / core / library bootstrap
#
#  Override the board or serial port:
#    FQBN="esp32:esp32:esp32s3:FlashSize=16M,PartitionScheme=app3M_fat9M_16MB" \
#    PORT=/dev/ttyACM0 ./build.sh --upload
# ===========================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE"

# --- configuration ---------------------------------------------------------
CORE_VERSION="3.3.12"
# default_8MB is not the biggest-app scheme, but it is the one with TWO app
# slots (ota_0 + ota_1, 3.19 MB each). huge_app gives a single 3 MB slot and is
# literally labelled "No OTA" in boards.txt, so it cannot accept an over-the-air
# update at all. Each slot still dwarfs the ~1.15 MB image.
FQBN="${FQBN:-esp32:esp32:esp32s3:FlashSize=8M,PartitionScheme=default_8MB}"
PORT="${PORT:-}"
ARDUINO_DATA="${ARDUINO_DATA:-$HOME/.arduino15}"
ARDUINO_USER="${ARDUINO_USER:-$HOME/Documents/Arduino}"
BUILD_DIR="${BUILD_DIR:-$HERE/build}"
EMBED_RAW=""
DO_DEPS=1
DO_UPLOAD=0
DO_MONITOR=0
BAUD="${BAUD:-115200}"

for a in "$@"; do
  case "$a" in
    --upload)   DO_UPLOAD=1 ;;
    --monitor)  DO_MONITOR=1 ;;
    --all)      DO_UPLOAD=1; DO_MONITOR=1 ;;
    --raw)      EMBED_RAW="--raw" ;;
    --no-deps)  DO_DEPS=0 ;;
    -h|--help)  sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done

export ARDUINO_DIRECTORIES_DATA="$ARDUINO_DATA"
export ARDUINO_DIRECTORIES_USER="$ARDUINO_USER"

say()  { printf '\n\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

# --- 1. arduino-cli --------------------------------------------------------
say "Locating arduino-cli"
if ! command -v arduino-cli >/dev/null 2>&1; then
  if [ -x "$HERE/bin/arduino-cli" ]; then
    PATH="$HERE/bin:$PATH"; export PATH
  else
    warn "arduino-cli not on PATH - installing into $HERE/bin"
    mkdir -p "$HERE/bin"
    curl -fsSL https://raw.githubusercontent.com/arduino/arduino-cli/master/install.sh \
      | BINDIR="$HERE/bin" sh || die "could not install arduino-cli"
    PATH="$HERE/bin:$PATH"; export PATH
  fi
fi
arduino-cli version

# --- 2. core + libraries ---------------------------------------------------
if [ "$DO_DEPS" = "1" ]; then
  say "Ensuring esp32:esp32@$CORE_VERSION and the required libraries"
  arduino-cli config init --overwrite >/dev/null 2>&1 || true
  arduino-cli config add board_manager.additional_urls \
    https://espressif.github.io/arduino-esp32/package_esp32_index.json >/dev/null 2>&1 || true
  arduino-cli core update-index >/dev/null

  if ! arduino-cli core list 2>/dev/null | grep -q "esp32:esp32 *$CORE_VERSION"; then
    arduino-cli core install "esp32:esp32@$CORE_VERSION"
  else
    echo "    esp32:esp32@$CORE_VERSION already installed"
  fi

  # RTClib (DS3231) + Adafruit BusIO come along as a dependency.
  # ModbusMaster is NOT used - the RTU master lives in modbus_sensor.cpp so the
  # CRC and the multi-drop timing stay under our control.
  for lib in RTClib ArduinoJson; do
    if arduino-cli lib list 2>/dev/null | grep -q "^$lib "; then
      echo "    library $lib already installed"
    else
      arduino-cli lib install "$lib"
    fi
  done
fi

# --- 3. frontend -----------------------------------------------------------
say "Building the Preact dashboard"
if [ ! -d "$HERE/dashboard/node_modules" ]; then
  ( cd "$HERE/dashboard" && npm install --no-audit --no-fund )
fi
( cd "$HERE/dashboard" \
    && npx tsc -p tsconfig.json --noEmit \
    && npx vite build ) || die "frontend build failed"

# --- 4. embed --------------------------------------------------------------
say "Embedding dist/ into frontend_data.h (gzip + base64 + ETag)"
node "$HERE/tools/embed_frontend.mjs" $EMBED_RAW

# --- 5. compile ------------------------------------------------------------
# arduino-cli resolves the toolchain from ARDUINO_DIRECTORIES_DATA. If the core
# is not there the failure surfaces much later as a confusing "platform not
# found", so check first and say what to do.
if [ ! -d "$ARDUINO_DATA/packages/esp32" ]; then
  die "esp32 core not found under $ARDUINO_DATA/packages/esp32
       run without --no-deps to bootstrap it, or point the script at an
       existing install:  ARDUINO_DATA=/path/to/.arduino15 ./build.sh"
fi

say "Compiling for $FQBN"
mkdir -p "$BUILD_DIR"
arduino-cli compile --fqbn "$FQBN" --build-path "$BUILD_DIR" "$HERE" \
  2>&1 | tee "$BUILD_DIR/compile.log"

BIN="$BUILD_DIR/esp32-s3-iot-fan-controller.ino.bin"
[ -f "$BIN" ] || die "compile produced no binary - see $BUILD_DIR/compile.log"
SIZE=$(wc -c < "$BIN")
printf '\n    image : %s  (%s bytes)\n' "$BIN" "$SIZE"

# --- 6. flash / monitor ----------------------------------------------------
if [ "$DO_UPLOAD" = "1" ] || [ "$DO_MONITOR" = "1" ]; then
  if [ -z "$PORT" ]; then
    PORT=$(arduino-cli board list 2>/dev/null | awk 'NR>1 && $1!="" {print $1; exit}')
  fi
  [ -n "$PORT" ] || die "no serial port found - set PORT=/dev/ttyUSB0"
  say "Port: $PORT"
fi

if [ "$DO_UPLOAD" = "1" ]; then
  say "Uploading"
  arduino-cli upload -p "$PORT" --fqbn "$FQBN" --input-dir "$BUILD_DIR" "$HERE"
fi

if [ "$DO_MONITOR" = "1" ]; then
  say "Serial monitor @ ${BAUD} baud (Ctrl-] to exit)"
  arduino-cli monitor -p "$PORT" --config "baudrate=$BAUD"
fi

cat <<EOF

Done.
  Dashboard  : connect to the AP printed on the serial console, or browse to
               the station IP once it joins your network.
  Login      : admin / admin   (change it in Settings > Security)
EOF
