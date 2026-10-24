#!/bin/zsh
# Starts the quiz server in the background and opens the host screen in Chrome.
# Usage: scripts/start.sh            (port 3000)
#        PORT=4000 scripts/start.sh
#        HOST_IP=192.168.2.18 scripts/start.sh   (if the QR code shows the wrong address)
set -e
cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
PID_FILE=".server.pid"
LOG_FILE="server.log"

if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "Quiz Cast is already running (pid $(cat "$PID_FILE"))."
else
  if lsof -tiTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $PORT is already in use by another program. Try: PORT=4000 $0"
    exit 1
  fi
  [[ -d node_modules ]] || npm install --silent
  PORT="$PORT" nohup node server.js > "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"
  for _ in {1..50}; do
    curl -s -o /dev/null "http://localhost:$PORT/host/" && break
    sleep 0.1
  done
  if ! kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo "Quiz Cast did not start. Last lines of $LOG_FILE:"
    tail -n 20 "$LOG_FILE"
    rm -f "$PID_FILE"
    exit 1
  fi
  sed -n '1,4p' "$LOG_FILE"
fi

if [[ "$1" != "--no-open" ]]; then
  open -a "Google Chrome" "http://localhost:$PORT/host/" 2>/dev/null || open "http://localhost:$PORT/host/"
fi
