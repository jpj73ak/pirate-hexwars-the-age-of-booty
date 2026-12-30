#!/usr/bin/env bash
# Runs every verification gate for Pirate Hexwars: the Blood server, the Python reference, the web client, and (optional) the
# browser e2e suite. Missing toolchains simply skip their step with a notice, so it works locally and in CI.
#
#   scripts/verify-all.sh                 # everything available (no browser e2e)
#   scripts/verify-all.sh --e2e           # also run web/client/tests/e2e_*.py (needs python playwright + Chromium)
#   scripts/verify-all.sh --skip-blood|--skip-python|--skip-client
#
# Toolchains: blood (blood/), python3 + websockets (PYTHONPATH=/tmp/wslib fallback), ruff, node/npm (web/client),
# CHROME_BIN for e2e, BOOTY_SERVER for the server binary the e2e scripts start (default ./booty-server if built, else server.py).
set -uo pipefail
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$HOME/.nvm/versions/node/v26.15.1/bin:$HOME/.local/venv/bin:$PATH"
ROOT="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$ROOT"
WS_LIB="${BOOTY_WS_LIB:-/tmp/wslib}"
if ! python3 -c 'import websockets' 2>/dev/null && [ -d "$WS_LIB" ]; then export PYTHONPATH="$WS_LIB${PYTHONPATH:+:$PYTHONPATH}"; fi

E2E=0; SKIP_BLOOD=0; SKIP_PY=0; SKIP_CLIENT=0
for a in "$@"; do case "$a" in
  --e2e) E2E=1 ;; --skip-blood) SKIP_BLOOD=1 ;; --skip-python) SKIP_PY=1 ;; --skip-client) SKIP_CLIENT=1 ;;
  -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
  *) echo "unknown option: $a" >&2; exit 2 ;;
esac; done

FAIL=0; SKIP=0
note() { printf '\n\033[1m== %s ==\033[0m\n' "$*"; }
run() {                                # run <label> <cmd...>; records failures, keeps going
  local label="$1"; shift
  echo "+ $*"
  if "$@"; then echo "-- ok: $label"; else echo "-- FAILED: $label"; FAIL=1; fi
}
skip() { echo "-- skip: $*"; SKIP=1; }

if [ "$SKIP_BLOOD" = 0 ]; then
  if command -v blood >/dev/null 2>&1; then
    note "Blood server (check / test / lint)"
    ( cd blood && run "blood check" blood check && run "blood test" blood test && run "blood lint" blood lint )
    if [ ! -x ./booty-server ] && [ -f scripts/build-server.sh ]; then
      note "Build booty-server"
      run "build-server" bash scripts/build-server.sh
    fi
    note "Sim/event parity oracle (28 cases)"
    run "sim_golden --check" python3 bench/sim_golden.py --check
    if [ -x ./booty-server ]; then
      note "Protocol parity (all 8 chapters)"
      for ch in ch1 ch2 ch3 ch4 ch5 ch6 ch7 ch8; do
        run "protocol parity $ch" python3 bench/protocol_parity.py --chapter "$ch" --states 6 \
          --check "bench/golden/$ch.json" --server-cmd "./booty-server --port {port}"
      done
      note "Black-box integration tests (31)"
      run "integration_tests.py" python3 blood/server/integration_tests.py
    else
      skip "protocol parity + integration (no ./booty-server binary; run scripts/build-server.sh)"
    fi
  else
    skip "Blood server gates (blood toolchain not on PATH)"
  fi
fi

if [ "$SKIP_PY" = 0 ]; then
  note "Python reference (ruff + unittest)"
  if command -v ruff >/dev/null 2>&1; then run "ruff check ." ruff check . --output-format concise; else skip "ruff (not installed)"; fi
  run "python unittest" python3 -m unittest discover -s tests
fi

if [ "$SKIP_CLIENT" = 0 ]; then
  note "Web client (tsc / vitest / build)"
  if command -v npm >/dev/null 2>&1 && [ -d web/client/node_modules ]; then
    ( cd web/client && run "tsc --noEmit" npx tsc --noEmit && run "vitest run" npx vitest run && run "npm run build" npm run build )
  else
    skip "web client (npm or web/client/node_modules missing)"
  fi
fi

if [ "$E2E" = 1 ]; then
  note "Browser e2e (Playwright against the game server)"
  if python3 -c 'import playwright' 2>/dev/null; then
    if [ -z "${BOOTY_SERVER:-}" ] && [ -x ./booty-server ]; then export BOOTY_SERVER="$ROOT/booty-server"; fi
    echo "BOOTY_SERVER=${BOOTY_SERVER:-<python server.py>}  CHROME_BIN=${CHROME_BIN:-<playwright default>}"
    for f in web/client/tests/e2e_*.py; do
      b="$(basename "$f")"
      if ( cd web/client/tests && python3 "$b" >"/tmp/booty_e2e_$b.log" 2>&1 ); then echo "-- ok: $b"; else echo "-- FAILED: $b"; grep -E '^FAIL' "/tmp/booty_e2e_$b.log" | head -5; FAIL=1; fi
    done
  else
    skip "browser e2e (python playwright not installed)"
  fi
fi

echo
if [ "$FAIL" = 0 ]; then echo "ALL CHECKS PASSED${SKIP:+ (some steps skipped)}"; else echo "SOME CHECKS FAILED"; fi
exit "$FAIL"
