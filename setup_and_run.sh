#!/usr/bin/env bash
# CHARM - one-click setup and run for macOS and Linux.
# Usage (from inside the CHARM folder):   bash setup_and_run.sh
set -u
cd "$(dirname "$0")" || exit 1

echo "============================================================"
echo "  CHARM - one-click setup and run"
echo "============================================================"
echo

# ---------- 1. Python (3.10 to 3.12 recommended) ----------
PY=""
for c in python3.12 python3.11 python3.10 python3 python; do
  if command -v "$c" >/dev/null 2>&1; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "[!] Python was not found."
  echo "    macOS:  brew install python@3.12      (or download from https://www.python.org/downloads/)"
  echo "    Linux:  sudo apt install python3 python3-venv python3-pip"
  exit 1
fi
"$PY" - <<'PYEOF'
import sys
v = sys.version_info[:2]
if v > (3, 12) or v < (3, 9):
    print("[i] You are using Python %d.%d. CHARM works best with Python 3.10 to 3.12." % v)
    print("    If the package install fails below, install Python 3.12 and run this script again.")
PYEOF

# ---------- 2. Git LFS files must be real files, not tiny placeholders ----------
if [ ! -f pose_landmarker.task ]; then
  echo "[!] pose_landmarker.task is missing. Run this script from inside the CHARM folder you cloned."
  exit 1
fi
if [ "$(wc -c < pose_landmarker.task)" -lt 100000 ]; then
  echo "[i] The model and character files are still Git LFS placeholders. Downloading them now..."
  git lfs install >/dev/null 2>&1
  git lfs pull
  if [ "$(wc -c < pose_landmarker.task)" -lt 100000 ]; then
    echo "[!] The large files could not be downloaded."
    echo "    Install Git LFS (macOS: brew install git-lfs), then run:  git lfs install && git lfs pull"
    exit 1
  fi
fi

# ---------- 3. Virtual environment and packages ----------
if [ ! -x venv/bin/python ]; then
  echo "[1/3] Creating a virtual environment..."
  "$PY" -m venv venv || { echo "[!] Could not create the virtual environment (Linux: sudo apt install python3-venv)."; exit 1; }
fi
# shellcheck disable=SC1091
source venv/bin/activate
if [ ! -f venv/.charm_ready ]; then
  echo "[2/3] Installing packages. This is only needed the first time and can take a few minutes..."
  python -m pip install --upgrade pip >/dev/null 2>&1
  if ! python -m pip install -r requirements.txt; then
    echo "[!] Installing packages failed."
    echo "    If your Python is 3.13 or newer, install Python 3.12, delete the folder named venv, and run this script again."
    exit 1
  fi
  touch venv/.charm_ready
fi

# ---------- 4. Blender (optional, only needed for Studio rendering) ----------
if [ -z "${CHARM_BLENDER:-}" ]; then
  for b in /Applications/Blender*.app/Contents/MacOS/Blender; do
    [ -x "$b" ] && CHARM_BLENDER="$b"
  done
  if [ -z "${CHARM_BLENDER:-}" ] && command -v blender >/dev/null 2>&1; then
    CHARM_BLENDER="$(command -v blender)"
  fi
fi
if [ -n "${CHARM_BLENDER:-}" ]; then
  export CHARM_BLENDER
  echo "[i] Blender found: $CHARM_BLENDER"
else
  echo "[i] Blender was not found. Live and the games still work. Studio rendering needs Blender: https://www.blender.org/download/"
fi

# ---------- 5. Character previews (so Live and the games work without Blender) ----------
mkdir -p outputs
for f in docs/outputs/preview_*.glb; do
  [ -e "$f" ] || continue
  t="outputs/$(basename "$f")"
  if [ ! -e "$t" ]; then cp "$f" "$t"; touch "$t"; fi
done

# ---------- 6. Pick a free port (macOS uses 5000 for AirPlay) ----------
PORT=5000
if command -v lsof >/dev/null 2>&1; then
  while lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
fi
export CHARM_PORT="$PORT"
URL="http://127.0.0.1:$PORT/"

# ---------- 7. Run ----------
echo
echo "[3/3] Starting CHARM at $URL"
echo "      Your browser will open in a few seconds. Keep this window open. Press Ctrl+C to stop."
echo
( sleep 5; if command -v open >/dev/null 2>&1; then open "$URL"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"; fi ) >/dev/null 2>&1 &
python app.py
