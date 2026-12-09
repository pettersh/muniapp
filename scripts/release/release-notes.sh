#!/usr/bin/env bash
# Prints Markdown release notes (specs/001-deployable-skeleton/contracts/release.md): the
# Upgrade-Note trailers since the previous release first, then the subject of every commit.
#
# Usage: scripts/release/release-notes.sh <from-tag|""> <to-ref>
#   from-tag  the previous release, or "" for the first release
#   to-ref    the commit being released
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <from-tag|\"\"> <to-ref>" >&2
  exit 1
fi
from="$1"
to="$2"
range="${to}"
if [[ -n "${from}" ]]; then
  range="${from}..${to}"
fi

notes=""
while IFS= read -r sha; do
  [[ -n "${sha}" ]] || continue
  while IFS= read -r note; do
    [[ -n "${note}" ]] && notes+="- ${note} (${sha})"$'\n'
  done < <(git log -1 --format='%(trailers:key=Upgrade-Note,valueonly)' "${sha}")
done < <(git log --no-merges --format='%h' "${range}")

if [[ -n "${notes}" ]]; then
  printf '## Before you update\n\n%s\n' "${notes}"
fi
printf '## Changes\n\n'
git log --no-merges --format='- %s (%h)' "${range}"
