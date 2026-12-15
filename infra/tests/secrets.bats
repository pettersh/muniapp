#!/usr/bin/env bats
# Check 7 of the deploy command, the sign-in secrets (specs/002-sign-in-and-access/contracts/deploy-command.md),
# without Azure: az is a stub that answers from the STUB_* variables.

setup() {
  LIB="$(cd "${BATS_TEST_DIRNAME}/.." && pwd)/lib/secrets.sh"
  STUBS="${BATS_TEST_TMPDIR}/stubs"
  mkdir -p "${STUBS}"
  cat >"${STUBS}/az" <<'STUB'
#!/usr/bin/env bash
# STUB_VAULT: the vault's name, or empty for a new installation.
# STUB_SECRETS: the secrets as "NAME=updated" words; a value never exists here.
# STUB_RUNNING: the running app's secret names, one per line.
case "$*" in
  "keyvault list"*) echo "${STUB_VAULT:-}" ;;
  "rest"*)
    # Like Resource Manager, two secrets a page, with a nextLink while more remain.
    url=""
    while [[ $# -gt 0 ]]; do [[ "$1" == "--url" ]] && url="$2"; shift; done
    skip=0
    [[ "${url}" == *'$skiptoken='* ]] && skip="${url##*\$skiptoken=}"
    for pair in ${STUB_SECRETS:-}; do
      jq -n --arg n "${pair%%=*}" --arg u "${pair#*=}" '{ name: $n, properties: { attributes: { updated: $u } } }'
    done | jq -s --argjson skip "${skip}" --arg base "${url%%&\$skiptoken=*}" '
      { value: .[$skip:$skip + 2] }
      + (if length > $skip + 2 then { nextLink: "\($base)&$skiptoken=\($skip + 2)" } else {} end)'
    ;;
  "containerapp show"*)
    [[ -n "${STUB_RUNNING:-}" ]] || exit 3
    printf '%s\n' "${STUB_RUNNING}"
    ;;
  *) echo "az stub: unexpected call: $*" >&2 && exit 99 ;;
esac
STUB
  chmod +x "${STUBS}/az"
  export PATH="${STUBS}:${PATH}"
  export STUB_VAULT="kv-muni-test"
  export STUB_SECRETS="" STUB_RUNNING=""
  ALL="BETTER-AUTH-SECRET=1 MICROSOFT-CLIENT-ID=2 MICROSOFT-CLIENT-SECRET=3 ADMIN-EMAIL=4"
}

# Runs the check and prints what it set, so the test can read both the log and the result.
check() {
  run bash -c "source '${LIB}'; secrets_check sub rg app; status=\$?
    echo \"push=\${PUSH_STATE} state=\${SIGN_IN_STATE} secrets=\${SIGN_IN_SECRETS} stamp=\${SECRETS_STAMP}\"; exit \${status}"
}

@test "a new installation without a vault deploys with sign-in off" {
  STUB_VAULT=""
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"no Key Vault yet"* ]]
  [[ "${output}" == *"state=not_configured secrets=[] stamp="* ]]
}

@test "a vault without any sign-in secret deploys with sign-in off" {
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"no sign-in secrets"* ]]
  [[ "${output}" == *"state=not_configured secrets=[]"* ]]
}

@test "some secrets missing stops the deployment and names them" {
  STUB_SECRETS="BETTER-AUTH-SECRET=1 ADMIN-EMAIL=4"
  check
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"MICROSOFT-CLIENT-ID MICROSOFT-CLIENT-SECRET"* ]]
  [[ "${output}" == *"az keyvault secret set --vault-name kv-muni-test --name MICROSOFT-CLIENT-ID"* ]]
}

@test "a secret the running app uses that is now missing stops the deployment" {
  STUB_SECRETS="BETTER-AUTH-SECRET=1 MICROSOFT-CLIENT-ID=2 MICROSOFT-CLIENT-SECRET=3"
  STUB_RUNNING=$'appinsights-connection-string\nbetter-auth-secret\nadmin-email'
  check
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"now missing: ADMIN-EMAIL"* ]]
}

@test "ALLOWED-EMAILS may be gone even when the running app still uses it (ADR-024)" {
  STUB_SECRETS="${ALL}"
  STUB_RUNNING=$'better-auth-secret\nadmin-email\nallowed-emails'
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" != *"now missing"* ]]
  [[ "${output}" == *'state=configured secrets=["BETTER-AUTH-SECRET","MICROSOFT-CLIENT-ID","MICROSOFT-CLIENT-SECRET","ADMIN-EMAIL"] stamp='* ]]
}

@test "all required secrets give configured" {
  STUB_SECRETS="${ALL}"
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" == *'state=configured secrets=["BETTER-AUTH-SECRET","MICROSOFT-CLIENT-ID","MICROSOFT-CLIENT-SECRET","ADMIN-EMAIL"] stamp='* ]]
}

@test "secrets on later pages of the listing are found" {
  STUB_SECRETS="OTHER-ONE=7 OTHER-TWO=8 ${ALL}"
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" == *'state=configured secrets=["BETTER-AUTH-SECRET","MICROSOFT-CLIENT-ID","MICROSOFT-CLIENT-SECRET","ADMIN-EMAIL"]'* ]]
}

@test "a leftover ALLOWED-EMAILS in the vault is not referenced" {
  STUB_SECRETS="${ALL} ALLOWED-EMAILS=5"
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" != *"ALLOWED-EMAILS"* ]]
}

@test "other secrets in the vault are not referenced" {
  STUB_SECRETS="${ALL} SOMETHING-ELSE=9"
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" != *"SOMETHING-ELSE"* ]]
}

@test "the stamp changes when one secret's update time changes" {
  STUB_SECRETS="${ALL}"
  check
  first="$(grep -o 'stamp=[0-9a-f]*' <<<"${output}")"
  [ "${#first}" -eq 70 ]
  check
  [ "$(grep -o 'stamp=[0-9a-f]*' <<<"${output}")" = "${first}" ]
  STUB_SECRETS="BETTER-AUTH-SECRET=1 MICROSOFT-CLIENT-ID=2 MICROSOFT-CLIENT-SECRET=changed ADMIN-EMAIL=4"
  check
  [ "$(grep -o 'stamp=[0-9a-f]*' <<<"${output}")" != "${first}" ]
}

@test "the next steps name every secret with placeholders only" {
  run bash -c "source '${LIB}'; SECRETS_VAULT=kv-muni-test; secrets_print_next_steps"
  [ "${status}" -eq 0 ]
  for name in BETTER-AUTH-SECRET MICROSOFT-CLIENT-ID MICROSOFT-CLIENT-SECRET ADMIN-EMAIL; do
    [[ "${output}" == *"--name ${name} "* ]]
  done
  [[ "${output}" != *"ALLOWED-EMAILS"* ]]
  [[ "${output}" == *'openssl rand -base64 48'* ]]
}

@test "both push secrets are referenced and stamped" {
  STUB_SECRETS="${ALL} VAPID-PUBLIC-KEY=5 VAPID-PRIVATE-KEY=6"
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"check 7: push secrets found"* ]]
  [[ "${output}" == *'push=configured state=configured secrets=["BETTER-AUTH-SECRET","MICROSOFT-CLIENT-ID","MICROSOFT-CLIENT-SECRET","ADMIN-EMAIL","VAPID-PUBLIC-KEY","VAPID-PRIVATE-KEY"] stamp='* ]]
  first="$(grep -o 'stamp=[0-9a-f]*' <<<"${output}")"
  STUB_SECRETS="${ALL} VAPID-PUBLIC-KEY=5 VAPID-PRIVATE-KEY=changed"
  check
  [ "$(grep -o 'stamp=[0-9a-f]*' <<<"${output}")" != "${first}" ]
}

@test "no push secrets deploys with push off" {
  STUB_SECRETS="${ALL}"
  check
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"deploying with push turned off"* ]]
  [[ "${output}" == *"push=not_configured state=configured"* ]]
  [[ "${output}" != *"VAPID"* ]]
}

@test "one push secret alone stops the deployment and names the other" {
  STUB_SECRETS="${ALL} VAPID-PUBLIC-KEY=5"
  check
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"push is only partly set up"*"missing: VAPID-PRIVATE-KEY"* ]]
  [[ "${output}" == *"az keyvault secret set --vault-name kv-muni-test --name VAPID-PRIVATE-KEY --value <privateKey>"* ]]
}

@test "a push secret the running app uses that is now gone stops the deployment" {
  STUB_SECRETS="${ALL}"
  STUB_RUNNING=$'better-auth-secret\nvapid-public-key\nvapid-private-key'
  check
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"now missing: VAPID-PUBLIC-KEY VAPID-PRIVATE-KEY"* ]]
}

@test "the push next steps make the keys and set both with placeholders only" {
  run bash -c "source '${LIB}'; SECRETS_VAULT=kv-muni-test; secrets_print_push_next_steps"
  [ "${status}" -eq 0 ]
  [[ "${output}" == *"web-push generate-vapid-keys --json"* ]]
  [[ "${output}" == *"--name VAPID-PUBLIC-KEY --value <publicKey>"* ]]
  [[ "${output}" == *"--name VAPID-PRIVATE-KEY --value <privateKey>"* ]]
}

@test "the check never asks Azure for a secret value" {
  ! grep -Eq 'keyvault secret (show|download)|/secrets/[^?]*\?.*value' "${LIB}"
}
