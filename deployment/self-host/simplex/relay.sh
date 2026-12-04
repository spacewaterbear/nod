#!/bin/sh
set -eu
for address in $(getent hosts "$SIMPLEX_CLIENT_HOST" | awk '{print $1}'); do
  if [ "${SOCAT_PEERADDR:-}" = "$address" ]; then
    exec socat - TCP:127.0.0.1:5225
  fi
done
exit 1
