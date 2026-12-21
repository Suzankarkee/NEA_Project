#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PROJECT_DIR="$(cd "$ROOT_DIR/.." && pwd)"

# Load defaults from scalability_test/.env without overriding shell variables.
load_dotenv_defaults() {
  local env_file="$1"
  [[ -f "$env_file" ]] || return 0

  local line key value
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    line="${line#"${line%%[![:space:]]*}"}"

    if [[ "$line" == export[[:space:]]* ]]; then
      line="${line#export}"
      line="${line#"${line%%[![:space:]]*}"}"
    fi

    [[ "$line" == *=* ]] || continue
    key="${line%%=*}"
    value="${line#*=}"

    key="${key%"${key##*[![:space:]]}"}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"

    if [[ "$value" =~ ^\"(.*)\"$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi
    if [[ "$value" =~ ^\'(.*)\'$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi

    if [[ -n "$key" && -z "${!key:-}" ]]; then
      export "$key=$value"
    fi
  done < "$env_file"
}

load_dotenv_defaults "$ROOT_DIR/.env"

HOST="${BASE_URL:-${TARGET_URL:-http://127.0.0.1:8000}}"
HOST="${HOST%/}"

resolve_locust_bin() {
  if [[ -n "${LOCUST_BIN:-}" ]]; then
    echo "$LOCUST_BIN"
  elif [[ -x "$PROJECT_DIR/backend/venv/bin/locust" ]]; then
    echo "$PROJECT_DIR/backend/venv/bin/locust"
  elif command -v locust >/dev/null 2>&1; then
    command -v locust
  else
    echo "Error: locust was not found." >&2
    echo "Install it with: $PROJECT_DIR/backend/venv/bin/pip install -r $ROOT_DIR/requirements.txt" >&2
    return 1
  fi
}

LOCUST_BIN="$(resolve_locust_bin)"

run_locust_test() {
  local scenario="$1"
  local locust_file="$2"
  shift 2

  if [[ -z "${NEA_USERNAME:-}" || -z "${NEA_PASSWORD:-}" ]]; then
    echo "Note: NEA_USERNAME / NEA_PASSWORD are not set."
    echo "      Only public pages/assets will be tested."
    echo "      Add credentials to $ROOT_DIR/.env to include authenticated API traffic."
    echo
  fi

  local stamp report_prefix status
  stamp="$(date +%Y%m%d_%H%M%S)"
  report_prefix="$ROOT_DIR/reports/${scenario}_${stamp}"
  mkdir -p "$ROOT_DIR/reports"

  echo "Scenario : $scenario"
  echo "Target   : $HOST"
  echo "Locust   : $LOCUST_BIN"
  echo "File     : $locust_file"
  echo

  status=0
  set +e
  "$LOCUST_BIN" \
    -f "$ROOT_DIR/$locust_file" \
    --host "$HOST" \
    --headless \
    --only-summary \
    --csv "$report_prefix" \
    --html "$report_prefix.html" \
    "$@"
  status=$?
  set -e

  echo
  echo "Reports saved:"
  echo "  HTML     : $report_prefix.html"
  echo "  Stats CSV: ${report_prefix}_stats.csv"
  echo "  Fail CSV : ${report_prefix}_failures.csv"

  exit "$status"
}
