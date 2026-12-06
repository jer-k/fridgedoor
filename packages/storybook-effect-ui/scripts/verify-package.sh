#!/usr/bin/env bash
set -euo pipefail

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
tarball="$scratch/storybook-effect-ui.tgz"

pnpm pack --out "$tarball"
pnpm exec publint run "$tarball" --strict
pnpm exec attw "$tarball" --profile esm-only

cp -R test/consumer "$scratch/consumer"
(
  cd "$scratch/consumer"
  npm install --no-audit --no-fund --save-dev "$tarball"
  bin=./node_modules/.bin
  "$bin/tsc" --noEmit
  STORYBOOK_DISABLE_TELEMETRY=1 "$bin/storybook" build
  "$bin/playwright" install chromium
  "$bin/playwright" test
)

if [[ $# -gt 0 ]]; then
  cp "$tarball" "$1"
fi
