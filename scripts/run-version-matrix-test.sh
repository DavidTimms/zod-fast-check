#!/bin/bash

# Runs the tests against specific versions of Zod and fast-check, for example:
#
#   ./scripts/run-version-matrix-test.sh zod@3.18.0 fast-check@3.0.0
#
# The library and tests are compiled with the locked versions of the
# dependencies, then run with the given versions. Afterwards, run "npm ci" to
# restore the locked versions.

set -e

PROXY=./tests/zod-fast-check-module-proxy.ts
ORIGINAL_PROXY=$(cat "$PROXY")
trap 'echo "$ORIGINAL_PROXY" > "$PROXY"' EXIT

npm ci
npm run build
echo 'export * from "../dist/zod-fast-check";' > "$PROXY"
npx tsc --project tests
npm install --no-save "$@"
echo "Running tests against versions $*"
npm run test dist/
