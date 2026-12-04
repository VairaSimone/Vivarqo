#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  echo "Usage: $0 <url> <log-file> [description] [timeout-seconds] [request-timeout-seconds]" >&2
}

if [[ $# -lt 2 || $# -gt 5 ]]; then
  usage
  exit 2
fi

url="$1"
log_file="$2"
description="${3:-$url}"
timeout_seconds="${4:-120}"
request_timeout_seconds="${5:-4}"

if [[ ! "$timeout_seconds" =~ ^[1-9][0-9]*$ || ! "$request_timeout_seconds" =~ ^[1-9][0-9]*$ ]]; then
  echo "Timeout values must be positive whole seconds." >&2
  exit 2
fi

start_seconds=$SECONDS
deadline_seconds=$((start_seconds + timeout_seconds))
attempts=0

while (( SECONDS < deadline_seconds )); do
  attempts=$((attempts + 1))
  remaining_seconds=$((deadline_seconds - SECONDS))
  request_timeout="$request_timeout_seconds"
  if (( remaining_seconds < request_timeout )); then
    request_timeout="$remaining_seconds"
  fi

  if curl --fail --silent --show-error \
    --connect-timeout "$request_timeout" \
    --max-time "$request_timeout" \
    --output /dev/null \
    "$url" 2>/dev/null; then
    elapsed_seconds=$((SECONDS - start_seconds))
    echo "$description is ready after ${elapsed_seconds}s ($attempts checks)."
    exit 0
  fi

  remaining_seconds=$((deadline_seconds - SECONDS))
  if (( remaining_seconds <= 0 )); then
    break
  fi
  sleep_seconds=2
  if (( remaining_seconds < sleep_seconds )); then
    sleep_seconds="$remaining_seconds"
  fi
  sleep "$sleep_seconds"
done

echo "Timed out after ${timeout_seconds}s waiting for $description at $url ($attempts checks)." >&2
echo "Listening TCP sockets:" >&2
if command -v ss >/dev/null 2>&1; then
  ss -ltnp >&2 || ss -ltn >&2 || true
else
  echo "ss is not installed on this runner." >&2
fi
echo "Process snapshot:" >&2
ps -eo pid,ppid,stat,etime,comm | tail -n 50 >&2 || true
echo "Recent service log ($log_file):" >&2
if [[ -f "$log_file" ]]; then
  tail -n 120 "$log_file" >&2
else
  echo "Log file does not exist." >&2
fi
exit 1
