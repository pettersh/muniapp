#!/usr/bin/env bash
# Prints true if a commit changes what the main installation runs since the last release, and
# false if it only changes files that are not deployed, such as documentation and tests
# (research R21). With no release yet, it prints true.
#
# Usage: scripts/release/needs-deploy.sh [--or-parent] [<commit>]
#   --or-parent  also print true if the commit changes deployed files since its parent. The
#                pipeline builds the image with this, because an older push may be deployed
#                before this one's turn comes, and this one must then be deployable too.
#   <commit>     defaults to HEAD
#
# The comparison is with the last release, not the previous commit, so a change whose deploy
# failed or was skipped is deployed with the next push. A file that matches none of the
# patterns below counts as deployed: a forgotten pattern costs an extra deploy, never a missed one.
set -euo pipefail

or_parent=false
if [[ "${1:-}" == "--or-parent" ]]; then
  or_parent=true
  shift
fi
commit="${1:-HEAD}"

# Files that change neither the image nor the infrastructure.
not_deployed=(
  ':(exclude,glob)**/*.md'
  ':(exclude)docs/'
  ':(exclude)specs/'
  ':(exclude)LICENSE'
  ':(exclude)AGENTS.md'
  ':(exclude).specify/'
  ':(exclude).claude/'
  ':(exclude).vscode/'
  ':(exclude).github/'
  ':(exclude,glob)**/tests/**'
  ':(exclude).editorconfig'
  ':(exclude).gitleaks.toml'
  ':(exclude).prettierrc.json'
  ':(exclude).prettierignore'
  ':(exclude).shellcheckrc'
  ':(exclude)eslint.config.js'
)

if [[ "${or_parent}" == true ]] && git rev-parse -q --verify "${commit}^" >/dev/null &&
  ! git diff --quiet "${commit}^" "${commit}" -- . "${not_deployed[@]}"; then
  echo true
  exit 0
fi

last_release="$(git describe --tags --abbrev=0 --match 'muniapp-*' "${commit}" 2>/dev/null || true)"
if [[ -z "${last_release}" ]]; then
  echo true
  exit 0
fi

if git diff --quiet "${last_release}" "${commit}" -- . "${not_deployed[@]}"; then
  echo false
else
  echo true
fi
