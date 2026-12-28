#!/bin/bash
# Builds ../Pirate-Hexwars.zip, keeping executable bits that Mac/Linux need.
set -euo pipefail
SELF="$(readlink -f "$0")"
ROOT="$(basename "$(dirname "$SELF")")"
cd "$(dirname "$SELF")/.." || exit 1
rm -f Pirate-Hexwars.zip
zip -r Pirate-Hexwars.zip "$ROOT" \
  -x '*/.git/*' '*/.git' '*/.gitignore' '*/__pycache__/*' '*/node_modules/*' '*/.pytest_cache/*' \
     '*.log' '*/.venv/*' '*/uv.lock' '*/deploy/*' '*/.dockerignore' '*/Dockerfile*' \
     '*/docker-compose*' '*/podman*' '*/Caddyfile*' '*.service' '*/.env' '*/.env.*' '*.pyc' >/dev/null
echo "Created $(pwd)/Pirate-Hexwars.zip"
