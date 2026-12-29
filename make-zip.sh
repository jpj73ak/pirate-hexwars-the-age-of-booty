#!/bin/bash
# Builds ../Pirate-Hexwars.zip: the game server/web bundle for hosting or sharing.
# Includes the built web client (web/dist), the prebuilt Blood server binary (booty-server) and the
# deploy/ templates (Dockerfile, docker-compose.yml, Caddyfile, systemd units, install-ubuntu.sh),
# but never local secrets/notes (deploy/.env, deploy/DEPLOY_VPS.md), git, caches or node_modules.
set -euo pipefail
SELF="$(readlink -f "$0")"
ROOT_DIR="$(dirname "$SELF")"
ROOT="$(basename "$ROOT_DIR")"
cd "$(dirname "$SELF")/.." || exit 1
if [ ! -x "$ROOT/booty-server" ]; then
  echo "booty-server is missing - build it first: scripts/build-server.sh" >&2
  exit 1
fi
if [ ! -f "$ROOT/web/dist/index.html" ]; then
  echo "web/dist/index.html is missing - build the web client first: (cd $ROOT/web/client && npm ci && npm run build)" >&2
  exit 1
fi
rm -f Pirate-Hexwars.zip
zip -r -q Pirate-Hexwars.zip "$ROOT" \
  -x '*/.git/*' '*/.git' '*/.gitignore' '*/__pycache__/*' '*/node_modules/*' '*/.pytest_cache/*' \
     '*/.ruff_cache/*' '*/.blood/*' '*.log' '*/.venv/*' '*/uv.lock' '*.pyc' \
     '*/deploy/.env' '*/deploy/DEPLOY_VPS.md'
echo "Created $(pwd)/Pirate-Hexwars.zip ($(du -h Pirate-Hexwars.zip | cut -f1))"
