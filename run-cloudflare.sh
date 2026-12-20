#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
PYTHON_BIN="$BACKEND_DIR/venv/bin/python"
PORT="${PORT:-8000}"

if [[ ! -x "$PYTHON_BIN" ]]; then
  echo "Error: Python virtualenv not found at $PYTHON_BIN" >&2
  exit 1
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "Error: cloudflared is not installed or not in PATH." >&2
  exit 1
fi

cleanup() {
  if [[ -n "${DJANGO_PID:-}" ]] && kill -0 "$DJANGO_PID" 2>/dev/null; then
    kill "$DJANGO_PID" 2>/dev/null || true
    wait "$DJANGO_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

echo "Starting Django server on http://127.0.0.1:${PORT} ..."
"$PYTHON_BIN" "$BACKEND_DIR/manage.py" runserver "127.0.0.1:${PORT}" &
DJANGO_PID=$!

# Give Django a moment to bind the port
sleep 2

echo "Starting Cloudflare Tunnel -> http://127.0.0.1:${PORT} ..."
cloudflared tunnel --url "http://127.0.0.1:${PORT}"
