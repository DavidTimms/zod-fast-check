#!/bin/bash

# Runs the tests against specific versions of Zod and fast-check, for example:
#
#   ./scripts/run-version-matrix-test.sh zod@3.18.0 fast-check@3.0.0
#
# The library and tests are compiled with the locked versions of the
# dependencies, then run with the given versions. Afterwards, run "npm ci" to
# restore the locked versions.

set -e

npm ci
npm run build:tests
npm install --no-save "$@"
echo "Running tests against versions $*"
npm run test:compiled
