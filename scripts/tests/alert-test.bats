#!/usr/bin/env bats
# scripts/alert-test.sh: arguments, and that the cookie never reaches a command line.

SCRIPT="$(cd "${BATS_TEST_DIRNAME}/.." && pwd)/alert-test.sh"

@test "an unknown kind exits 1" {
  run "${SCRIPT}" fire https://muni.example.com
  [ "${status}" -eq 1 ]
}

@test "a base URL with a path exits 1" {
  run "${SCRIPT}" replication https://muni.example.com/app
  [ "${status}" -eq 1 ]
}

@test "the cookie is passed to curl on standard input, not as an argument" {
  stubs="${BATS_TEST_TMPDIR}/stubs"
  mkdir -p "${stubs}"
  cat >"${stubs}/curl" <<'STUB'
#!/usr/bin/env bash
echo "$*" >"${BATS_TEST_TMPDIR}/args"
cat >"${BATS_TEST_TMPDIR}/stdin"
printf 204
STUB
  chmod +x "${stubs}/curl"
  PATH="${stubs}:${PATH}" run bash -c "echo '__Secure-better-auth.session_token=secret' | '${SCRIPT}' late-reminder https://muni.example.com"
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"alert-test late-reminder: 204"* ]]
  ! grep -q secret "${BATS_TEST_TMPDIR}/args"
  grep -q secret "${BATS_TEST_TMPDIR}/stdin"
  [[ "${output}" != *secret* ]]
}
