#!/bin/zsh
# Stops the quiz server started by scripts/start.sh.
cd "$(dirname "$0")/.."
PID_FILE=".server.pid"

if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  pid="$(cat "$PID_FILE")"
  kill "$pid"
  for _ in {1..30}; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
  done
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid"
  echo "Quiz Cast stopped."
else
  echo "Quiz Cast is not running."
fi
rm -f "$PID_FILE"
