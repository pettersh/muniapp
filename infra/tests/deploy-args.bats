#!/usr/bin/env bats
# Argument and checkout checks of the deploy command (contracts/deploy-command.md), without Azure:
# az and curl are stubs, and the command runs from a copy of infra/ in a temporary git repository.

setup() {
  REPO_SRC="$(cd "${BATS_TEST_DIRNAME}/../.." && pwd)"
  REPO="${BATS_TEST_TMPDIR}/repo"
  mkdir -p "${REPO}"
  cp -r "${REPO_SRC}/infra" "${REPO}/infra"
  rm -f "${REPO}"/infra/settings.json
  git -C "${REPO}" init -q
  git -C "${REPO}" -c user.email=t@example.com -c user.name=test add -A
  git -C "${REPO}" -c user.email=t@example.com -c user.name=test commit -qm init
  HEAD_SHA="$(git -C "${REPO}" rev-parse HEAD)"

  SETTINGS="${BATS_TEST_TMPDIR}/settings.json"
  cp "${REPO_SRC}/infra/settings.example.json" "${SETTINGS}"

  STUBS="${BATS_TEST_TMPDIR}/stubs"
  mkdir -p "${STUBS}"
  cat >"${STUBS}/az" <<'STUB'
#!/usr/bin/env bash
# Answers what the checks ask, and fails anything that would change Azure.
case "$*" in
  "account show"*) echo '{}' ;;
  "group show"*) echo '{}' ;;
  "containerapp show"*)
    [[ -n "${STUB_RUNNING_VERSION:-}" ]] || exit 3
    echo "${STUB_RUNNING_VERSION}"
    ;;
  "rest"*) exit 1 ;;
  "keyvault list"*) echo "" ;;
  "containerapp env certificate list"*) echo 0 ;;
  "deployment group what-if"*) echo "what-if: no changes" ;;
  *) echo "az stub: unexpected call: $*" >&2 && exit 99 ;;
esac
STUB
  cat >"${STUBS}/curl" <<'STUB'
#!/usr/bin/env bash
# The image exists.
for arg in "$@"; do
  [[ "${arg}" == "-I" ]] && printf 'HTTP/2 200\r\n\r\n' && exit 0
done
echo '{"token":"t"}'
STUB
  chmod +x "${STUBS}/az" "${STUBS}/curl"
  export PATH="${STUBS}:${PATH}"
}

deploy() {
  run "${REPO}/infra/deploy.sh" "$@"
}

@test "a missing --settings exits 1" {
  deploy --version "sha-${HEAD_SHA}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"--settings and --version are required"* ]]
}

@test "a missing --version exits 1" {
  deploy --settings "${SETTINGS}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"--settings and --version are required"* ]]
}

@test "an unknown argument exits 1" {
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}" --force
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"unknown argument: --force"* ]]
}

@test "a version in the wrong form exits 1" {
  deploy --settings "${SETTINGS}" --version "v1.2.3"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"must be a release"* ]]
}

@test "an invalid settings file exits 1" {
  echo '{}' >"${SETTINGS}"
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"subscriptionId: is required"* ]]
}

@test "the checked-out commit passes all checks" {
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}" --what-if
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"what-if"* ]]
}

@test "a sha version that does not match HEAD exits 1" {
  deploy --settings "${SETTINGS}" --version "sha-0000000000000000000000000000000000000000"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"not at sha-0000000000000000000000000000000000000000"* ]]
}

@test "a release that is not the checked-out tag exits 1" {
  deploy --settings "${SETTINGS}" --version "muniapp-2026-12-09_1432"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"git checkout muniapp-2026-12-09_1432"* ]]
}

@test "the checked-out release tag passes" {
  git -C "${REPO}" tag muniapp-2026-12-09_1432
  deploy --settings "${SETTINGS}" --version "muniapp-2026-12-09_1432" --what-if
  [ "${status}" -eq 0 ]
}

@test "local changes in infra/ exit 1" {
  echo "// changed" >>"${REPO}/infra/main.bicep"
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"infra/ has local changes"* ]]
}

@test "a new untracked file in infra/ exits 1" {
  echo "x" >"${REPO}/infra/extra.bicep"
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}"
  [ "${status}" -eq 1 ]
}

@test "a missing image exits 1" {
  printf '#!/usr/bin/env bash\nfor a in "$@"; do [[ "$a" == -I ]] && printf "HTTP/2 404\\r\\n\\r\\n" && exit 0; done\n' >"${STUBS}/curl"
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"cannot be pulled anonymously"* ]]
}

@test "a release older than the running one exits 1" {
  git -C "${REPO}" tag muniapp-2026-12-09_1432
  STUB_RUNNING_VERSION="muniapp-2026-12-10_0815" deploy --settings "${SETTINGS}" --version "muniapp-2026-12-09_1432"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"older than the running muniapp-2026-12-10_0815"* ]]
}

@test "a release older than the running one passes with --allow-older" {
  git -C "${REPO}" tag muniapp-2026-12-09_1432
  STUB_RUNNING_VERSION="muniapp-2026-12-10_0815" deploy --settings "${SETTINGS}" --version "muniapp-2026-12-09_1432" --allow-older --what-if
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"warning: deploying muniapp-2026-12-09_1432, which is older"* ]]
}

@test "a same-minute release with a suffix counts as newer" {
  git -C "${REPO}" tag muniapp-2026-12-09_1432-2
  STUB_RUNNING_VERSION="muniapp-2026-12-09_1432" deploy --settings "${SETTINGS}" --version "muniapp-2026-12-09_1432-2" --what-if
  [ "${status}" -eq 0 ]
}

@test "a newer release passes" {
  git -C "${REPO}" tag muniapp-2026-12-10_0815
  STUB_RUNNING_VERSION="muniapp-2026-12-09_1432" deploy --settings "${SETTINGS}" --version "muniapp-2026-12-10_0815" --what-if
  [ "${status}" -eq 0 ]
}

@test "a sha version is never refused as older" {
  STUB_RUNNING_VERSION="muniapp-2099-01-01_0000" deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}" --what-if
  [ "${status}" -eq 0 ]
}

@test "the email address is never printed" {
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}" --what-if
  [[ "${output}" != *"operator@example.com"* ]]
}

@test "the alerts line is printed, without the email address" {
  deploy --settings "${SETTINGS}" --version "sha-${HEAD_SHA}" --what-if
  [[ "${output}" == *"deploy: alerts: on, sent to the alert email address"* ]]
  [[ "${output}" != *"operator@example.com"* ]]
}
