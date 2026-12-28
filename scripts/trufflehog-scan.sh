#!/usr/bin/env bash
# TruffleHog secret scan used by pre-commit and pre-push hooks.
# pre-commit scans the changes about to be committed; pre-push scans the full history.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if ! command -v trufflehog >/dev/null 2>&1; then
  echo "TruffleHog is required for secret scanning. Install it from https://github.com/trufflesecurity/trufflehog" >&2
  exit 1
fi
mode="${1:-pre-commit}"
results="verified,unverified,unknown"
if [[ "$mode" == "pre-push" || "$mode" == "all" ]]; then
  trufflehog git "file://$PWD" --no-update --results="$results" --fail
else
  if git rev-parse --verify HEAD >/dev/null 2>&1; then
    trufflehog git "file://$PWD" --since-commit HEAD --no-update --results="$results" --fail
  else
    mapfile -d '' files < <(git diff --cached --name-only -z --diff-filter=ACM)
    if ((${#files[@]})); then
      trufflehog filesystem --no-update --results="$results" --fail -- "${files[@]}"
    fi
  fi
fi
