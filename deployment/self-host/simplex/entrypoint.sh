#!/bin/sh
set -eu
[ -n "${SIMPLEX_DB_KEY:-}" ] || { echo 'SIMPLEX_DB_KEY is required. Run sh setup.sh to add it to .env.' >&2; exit 1; }
[ -n "${SIMPLEX_CLIENT_HOST:-}" ] || { echo 'SIMPLEX_CLIENT_HOST is required.' >&2; exit 1; }
simplex-chat -p 5225 -d /data/bot -k "$SIMPLEX_DB_KEY" --create-bot-display-name Nod -y < /dev/null &
chat=$!
socat TCP-LISTEN:5226,fork,reuseaddr EXEC:/usr/local/bin/simplex-relay &
relay=$!
trap 'kill "$chat" "$relay" 2>/dev/null; exit 0' TERM INT
while kill -0 "$chat" 2>/dev/null && kill -0 "$relay" 2>/dev/null; do
  sleep 2
done
kill "$chat" "$relay" 2>/dev/null || true
echo 'The SimpleX chat process or its relay stopped.' >&2
exit 1
