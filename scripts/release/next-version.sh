#!/usr/bin/env bash
# Prints the next release version (specs/001-deployable-skeleton/contracts/release.md):
# muniapp-YYYY-MM-DD_HHmm in UTC, with -2, -3 and so on added if that tag already exists.
#
# Usage: scripts/release/next-version.sh
#   RELEASE_TIME  optional; a time `date -d` understands, instead of now (for tests)
set -euo pipefail

base="muniapp-$(date -u -d "${RELEASE_TIME:-now}" +%Y-%m-%d_%H%M)"
version="${base}"
n=2
while git rev-parse -q --verify "refs/tags/${version}" >/dev/null; do
  version="${base}-${n}"
  n=$((n + 1))
done
echo "${version}"
