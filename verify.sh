#!/bin/sh
set -eu
export PORT=4195 HOLD_MS=4000 CAPACITY=50
project="flashseatverify$$"
stack(){ docker compose -p "$project" "$@"; }
trap 'stack down -v' EXIT
stack up -d --build
for i in $(seq 1 40); do
 if curl -fsS http://127.0.0.1:4195/ >/dev/null; then break; fi
 sleep 1
done
stack exec -T app npm run check
stack exec -T -e TEST_URL=http://127.0.0.1:4174 app npm test
