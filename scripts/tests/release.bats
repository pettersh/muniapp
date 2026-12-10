#!/usr/bin/env bats
# The release scripts (contracts/release.md), against a temporary git repository.

setup() {
  SCRIPTS="$(cd "${BATS_TEST_DIRNAME}/../release" && pwd)"
  REPO="${BATS_TEST_TMPDIR}/repo"
  mkdir -p "${REPO}"
  cd "${REPO}"
  git init -q
  git config user.email test@example.com
  git config user.name test
}

commit() {
  git commit -q --allow-empty -m "$1"
}

@test "the version is muniapp-YYYY-MM-DD_HHmm in UTC" {
  commit "first"
  RELEASE_TIME="2026-12-09T15:32:00+01:00" run "${SCRIPTS}/next-version.sh"
  [ "${status}" -eq 0 ]
  [ "${output}" = "muniapp-2026-12-09_1432" ]
}

@test "the version is valid now, as a git tag and as an image tag" {
  commit "first"
  run "${SCRIPTS}/next-version.sh"
  [[ "${output}" =~ ^muniapp-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}$ ]]
  git check-ref-format "refs/tags/${output}"
  [[ "${output}" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]
}

@test "a release in the same minute gets -2, then -3" {
  commit "first"
  git tag muniapp-2026-12-09_1432
  RELEASE_TIME="2026-12-09T14:32:00Z" run "${SCRIPTS}/next-version.sh"
  [ "${output}" = "muniapp-2026-12-09_1432-2" ]
  git tag muniapp-2026-12-09_1432-2
  RELEASE_TIME="2026-12-09T14:32:00Z" run "${SCRIPTS}/next-version.sh"
  [ "${output}" = "muniapp-2026-12-09_1432-3" ]
}

@test "versions sort as text in the order they were released" {
  sorted="$(printf '%s\n' muniapp-2026-12-10_0815 muniapp-2026-12-09_1432-2 muniapp-2026-12-09_1432 | LC_ALL=C sort)"
  [ "${sorted}" = "$(printf '%s\n' muniapp-2026-12-09_1432 muniapp-2026-12-09_1432-2 muniapp-2026-12-10_0815)" ]
}

@test "notes list the commits since the previous release, without upgrade notes when there are none" {
  commit "Old change"
  git tag muniapp-2026-12-09_1432
  commit "Add the placeholder page"
  commit "Fix the health check"
  run "${SCRIPTS}/release-notes.sh" muniapp-2026-12-09_1432 HEAD
  [ "${status}" -eq 0 ]
  [[ "${output}" != *"Before you update"* ]]
  [[ "${output}" == "## Changes"* ]]
  [[ "${output}" == *"- Fix the health check ("* ]]
  [[ "${output}" == *"- Add the placeholder page ("* ]]
  [[ "${output}" != *"Old change"* ]]
}

@test "notes put Upgrade-Note trailers first, with their commit" {
  commit "Old change"
  git tag muniapp-2026-12-09_1432
  git commit -q --allow-empty -m "Add Microsoft sign-in" -m "Upgrade-Note: Add the Key Vault secrets MICROSOFT-CLIENT-ID and MICROSOFT-CLIENT-SECRET before updating."
  commit "Fix a typo"
  sha="$(git log --format=%h --grep 'Microsoft')"
  run "${SCRIPTS}/release-notes.sh" muniapp-2026-12-09_1432 HEAD
  [ "${status}" -eq 0 ]
  [[ "${output}" == "## Before you update"* ]]
  [[ "${output}" == *"- Add the Key Vault secrets MICROSOFT-CLIENT-ID and MICROSOFT-CLIENT-SECRET before updating. (${sha})"* ]]
  [[ "${output}" == *"## Changes"* ]]
  [[ "${output}" == *"- Add Microsoft sign-in ("* ]]
  [[ "${output}" == *"- Fix a typo ("* ]]
}

@test "the first release lists every commit" {
  commit "First"
  commit "Second"
  run "${SCRIPTS}/release-notes.sh" "" HEAD
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"- First ("* ]]
  [[ "${output}" == *"- Second ("* ]]
}

@test "release-notes needs two arguments" {
  run "${SCRIPTS}/release-notes.sh" HEAD
  [ "${status}" -eq 1 ]
}

change() {
  mkdir -p "$(dirname "$1")"
  echo "$RANDOM" >>"$1"
  git add "$1"
  git commit -q -m "Change $1"
}

@test "with no release yet, a deploy is needed" {
  change apps/server/src/main.ts
  run "${SCRIPTS}/needs-deploy.sh"
  [ "${status}" -eq 0 ]
  [ "${output}" = "true" ]
}

@test "documentation, specs, tests and the workflow alone need no deploy" {
  change apps/server/src/main.ts
  git tag muniapp-2026-12-09_1432
  change docs/deployment.md
  change specs/001-deployable-skeleton/spec.md
  change apps/server/README.md
  change apps/server/tests/unit/app.test.ts
  change infra/tests/deploy-args.bats
  change .github/workflows/main.yml
  change AGENTS.md
  run "${SCRIPTS}/needs-deploy.sh"
  [ "${output}" = "false" ]
}

@test "a change to the app, the image or the infrastructure needs a deploy" {
  for file in apps/web/src/main.tsx packages/shared/src/i18n/nb.json Dockerfile pnpm-lock.yaml infra/main.bicep infra/deploy.sh; do
    change apps/server/src/main.ts
    git tag -f muniapp-2026-12-09_1432 >/dev/null
    change docs/deployment.md
    change "${file}"
    run "${SCRIPTS}/needs-deploy.sh"
    [ "${output}" = "true" ]
  done
}

@test "a change since the last release still needs a deploy after a documentation-only commit" {
  change apps/server/src/main.ts
  git tag muniapp-2026-12-09_1432
  change apps/server/src/app.ts
  change docs/deployment.md
  run "${SCRIPTS}/needs-deploy.sh"
  [ "${output}" = "true" ]
}

@test "an older commit can be checked" {
  change apps/server/src/main.ts
  git tag muniapp-2026-12-09_1432
  change docs/deployment.md
  doc_commit="$(git rev-parse HEAD)"
  change apps/server/src/app.ts
  run "${SCRIPTS}/needs-deploy.sh" "${doc_commit}"
  [ "${output}" = "false" ]
}

@test "a change that a later commit undoes needs no deploy, but --or-parent still says to build it" {
  mkdir -p apps && echo "one" >apps/main.ts
  git add apps/main.ts
  git commit -q -m "first"
  git tag muniapp-2026-12-09_1432
  echo "two" >apps/main.ts
  git commit -q -am "change"
  echo "one" >apps/main.ts
  git commit -q -am "undo the change"
  run "${SCRIPTS}/needs-deploy.sh"
  [ "${output}" = "false" ]
  run "${SCRIPTS}/needs-deploy.sh" --or-parent
  [ "${output}" = "true" ]
}

@test "--or-parent says false when neither the parent nor the last release differ" {
  change apps/server/src/main.ts
  git tag muniapp-2026-12-09_1432
  change docs/deployment.md
  run "${SCRIPTS}/needs-deploy.sh" --or-parent
  [ "${output}" = "false" ]
}
