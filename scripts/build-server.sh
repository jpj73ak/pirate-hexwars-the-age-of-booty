#!/usr/bin/env bash
# Builds the default game server (Blood) into ./booty-server at the repo root.
# Requirements: the Blood toolchain (blood 0.0.26+) on PATH or in ~/.blood/bin.
# The Python server.py + booty/ remain in the repo as the reference implementation and parity oracle.
set -euo pipefail
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
ROOT="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
OUT="${1:-$ROOT/booty-server}"
cd "$ROOT/blood"
blood build booty.server.main -o "$OUT"
echo "Built $OUT"
echo "Run: $OUT --web-dir $ROOT/web/dist --host 127.0.0.1 --port 8770"
