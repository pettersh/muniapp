#!/usr/bin/env bats
# Validation of the settings file (contracts/settings-file.md).

setup() {
  REPO="$(cd "${BATS_TEST_DIRNAME}/../.." && pwd)"
  # shellcheck source=../lib/settings.sh
  source "${REPO}/infra/lib/settings.sh"
  FILE="${BATS_TEST_TMPDIR}/settings.json"
  cp "${REPO}/infra/settings.example.json" "${FILE}"
}

# Applies a jq filter to the settings file.
edit() {
  local tmp="${FILE}.tmp"
  jq "$1" "${FILE}" >"${tmp}" && mv "${tmp}" "${FILE}"
}

@test "the example passes and gets the defaults" {
  settings_load "${FILE}"
  [ "$(settings_get environmentName)" = "prod" ]
  [ "$(settings_get budgetAmount)" = "100" ]
  [ "$(settings_get image)" = "ghcr.io/pettersh/muniapp" ]
}

@test "missing optional fields get their defaults" {
  edit 'del(.customDomain, .budgetAmount, .image)'
  settings_load "${FILE}"
  [ "$(settings_get customDomain)" = "" ]
  [ "$(settings_get budgetAmount)" = "100" ]
  [ "$(settings_get image)" = "ghcr.io/pettersh/muniapp" ]
}

@test "a custom domain passes" {
  edit '.customDomain = "app.example.com"'
  settings_load "${FILE}"
  [ "$(settings_get customDomain)" = "app.example.com" ]
}

@test "a missing required field fails and names it" {
  edit 'del(.subscriptionId)'
  run settings_load "${FILE}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"subscriptionId: is required"* ]]
}

@test "an unknown field fails and names it" {
  edit '.enviromentName = "typo"'
  run settings_load "${FILE}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"enviromentName: is not a known field"* ]]
}

@test "a region outside the EU/EEA fails" {
  edit '.location = "eastus"'
  run settings_load "${FILE}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"location: must be an EU/EEA Azure region"* ]]
}

@test "an invalid environmentName fails" {
  for name in "Prod" "pr" "production-one" "abcdefghijklm" "prod_1"; do
    edit ".environmentName = \"${name}\""
    run settings_load "${FILE}"
    [ "${status}" -eq 1 ]
    [[ "${output}" == *"environmentName: must be 3-12 lowercase letters and digits"* ]]
  done
}

@test "a negative or zero budgetAmount fails" {
  for amount in -10 0 '"50"'; do
    edit ".budgetAmount = ${amount}"
    run settings_load "${FILE}"
    [ "${status}" -eq 1 ]
    [[ "${output}" == *"budgetAmount: must be a number greater than 0"* ]]
  done
}

@test "an invalid email address fails without printing it" {
  edit '.alertEmail = "not-an-address"'
  run settings_load "${FILE}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"alertEmail: must be an email address"* ]]
  [[ "${output}" != *"not-an-address"* ]]
}

@test "the messages never contain the email address" {
  edit 'del(.subscriptionId) | .location = "eastus"'
  run settings_load "${FILE}"
  [ "${status}" -eq 1 ]
  [[ "${output}" != *"operator@example.com"* ]]
}

@test "a file that is not JSON fails" {
  echo "not json" >"${FILE}"
  run settings_load "${FILE}"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"is not a JSON object"* ]]
}

@test "a missing file fails" {
  run settings_load "${BATS_TEST_TMPDIR}/missing.json"
  [ "${status}" -eq 1 ]
  [[ "${output}" == *"cannot read the settings file"* ]]
}
