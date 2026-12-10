#!/usr/bin/env bash
# Check 7 of the deploy command: the sign-in secrets in Key Vault
# (specs/002-sign-in-and-access/contracts/deploy-command.md, research R10).
# Source this file; it defines functions only. Needs az, jq and sha256sum.
#
#   secrets_check <subscription> <resource group> <container app>
#
# It lists the secrets through Azure Resource Manager, which gives names and update times and never
# values, and reads which secrets the running app references (names only). On success it sets:
#
#   SIGN_IN_STATE       configured or not_configured
#   SIGN_IN_SECRETS     JSON array of the Key Vault secret names to reference
#   SECRETS_STAMP       SHA-256 of the sorted name:updated pairs of those secrets, or empty
#   SECRETS_VAULT       the vault's name, or empty when there is none yet
#
# It returns 1, after naming the missing secrets, when the deployment must stop.

# The variables are set for deploy.sh, which sources this file.
# shellcheck disable=SC2034

SECRETS_REQUIRED=(BETTER-AUTH-SECRET MICROSOFT-CLIENT-ID MICROSOFT-CLIENT-SECRET ADMIN-EMAIL)
SECRETS_OPTIONAL=(ALLOWED-EMAILS)

SIGN_IN_STATE="not_configured"
SIGN_IN_SECRETS="[]"
SECRETS_STAMP=""
SECRETS_VAULT=""

secrets_log() { echo "deploy: $*" >&2; }

# Prints the command that sets one secret. The value is a placeholder, never a real value.
secrets_set_command() {
  local vault="$1" name="$2" value="<value>"
  # Printed as a command for the operator to run, so nothing in it may expand here.
  # shellcheck disable=SC2016
  case "${name}" in
    BETTER-AUTH-SECRET) value='"$(openssl rand -base64 48)"' ;;
    MICROSOFT-CLIENT-ID) value="<the app registration's client ID>" ;;
    MICROSOFT-CLIENT-SECRET) value="<the app registration's client secret>" ;;
    ADMIN-EMAIL) value="<the administrator's email address>" ;;
    ALLOWED-EMAILS) value='"<addresses, separated by commas>"' ;;
  esac
  echo "  az keyvault secret set --vault-name ${vault} --name ${name} --value ${value}"
}

secrets_check() {
  local subscription="$1" resource_group="$2" container_app="$3"
  local listing page url pages running name missing=() referenced=() pairs stale=()

  SIGN_IN_STATE="not_configured"
  SIGN_IN_SECRETS="[]"
  SECRETS_STAMP=""
  SECRETS_VAULT="$(az keyvault list --subscription "${subscription}" --only-show-errors \
    --resource-group "${resource_group}" --query "[?tags.app=='muni'].name | [0]" -o tsv 2>/dev/null || true)"

  # A new installation: no Key Vault yet. Deploy without sign-in, which turns it off (research R11).
  if [[ -z "${SECRETS_VAULT}" ]]; then
    secrets_log "check 7: no Key Vault yet; deploying with sign-in turned off"
    return 0
  fi

  # Names and update times only, through Resource Manager: the deploy identity's Contributor role
  # allows it, and it never returns a value. Resource Manager pages even a short list, so follow
  # nextLink until there is none.
  url="https://management.azure.com/subscriptions/${subscription}/resourceGroups/${resource_group}/providers/Microsoft.KeyVault/vaults/${SECRETS_VAULT}/secrets?api-version=2023-07-01"
  listing="[]"
  for ((pages = 0; pages < 50; pages++)); do
    if ! page="$(az rest --method get --only-show-errors --url "${url}" -o json 2>/dev/null)"; then
      secrets_log "check 7: cannot list the secrets in Key Vault ${SECRETS_VAULT}"
      return 1
    fi
    listing="$(jq -c --argjson acc "${listing}" \
      '$acc + [(.value // [])[] | { name: .name, updated: .properties.attributes.updated }]' <<<"${page}")"
    url="$(jq -r '.nextLink // empty' <<<"${page}")"
    [[ -n "${url}" ]] || break
  done
  if [[ -n "${url}" ]]; then
    secrets_log "check 7: too many pages of secrets in Key Vault ${SECRETS_VAULT}"
    return 1
  fi

  # The secrets the running app references, by their container app names (lower case).
  running="$(az containerapp show --subscription "${subscription}" --only-show-errors \
    --name "${container_app}" --resource-group "${resource_group}" \
    --query "properties.configuration.secrets[].name" -o tsv 2>/dev/null || true)"

  has_secret() { jq -e --arg n "$1" 'any(.[]; .name == $n)' <<<"${listing}" >/dev/null; }

  for name in "${SECRETS_REQUIRED[@]}"; do
    has_secret "${name}" || missing+=("${name}")
  done
  for name in "${SECRETS_REQUIRED[@]}" "${SECRETS_OPTIONAL[@]}"; do
    if grep -qxF "${name,,}" <<<"${running}" && ! has_secret "${name}"; then
      stale+=("${name}")
    fi
  done

  if [[ ${#stale[@]} -gt 0 ]]; then
    secrets_log "check 7: the running app uses these Key Vault secrets, which are now missing: ${stale[*]}"
    secrets_log "set them again before deploying:"
    for name in "${stale[@]}"; do secrets_set_command "${SECRETS_VAULT}" "${name}" >&2; done
    return 1
  fi

  if [[ ${#missing[@]} -eq ${#SECRETS_REQUIRED[@]} ]]; then
    secrets_log "check 7: no sign-in secrets in Key Vault ${SECRETS_VAULT} yet; deploying with sign-in turned off"
    return 0
  fi

  if [[ ${#missing[@]} -gt 0 ]]; then
    secrets_log "check 7: sign-in is only partly set up. These Key Vault secrets are missing: ${missing[*]}"
    secrets_log "set them, then run this command again (docs/deployment.md, Sign-in):"
    for name in "${missing[@]}"; do secrets_set_command "${SECRETS_VAULT}" "${name}" >&2; done
    return 1
  fi

  referenced=("${SECRETS_REQUIRED[@]}")
  for name in "${SECRETS_OPTIONAL[@]}"; do
    has_secret "${name}" && referenced+=("${name}")
  done
  SIGN_IN_STATE="configured"
  SIGN_IN_SECRETS="$(printf '%s\n' "${referenced[@]}" | jq -R . | jq -sc .)"
  pairs="$(jq -r --argjson names "${SIGN_IN_SECRETS}" \
    '.[] | select(.name as $n | $names | index($n)) | "\(.name):\(.updated)"' <<<"${listing}" | LC_ALL=C sort)"
  SECRETS_STAMP="$(printf '%s' "${pairs}" | sha256sum | cut -d' ' -f1)"
  secrets_log "check 7: sign-in secrets found: ${referenced[*]}"
  return 0
}

# Printed after a deployment without sign-in, so the operator knows what to set next.
secrets_print_next_steps() {
  local vault="${SECRETS_VAULT:-<the Key Vault from the deployment>}"
  secrets_log "sign-in is turned off until these Key Vault secrets are set (docs/deployment.md, Sign-in):"
  for name in "${SECRETS_REQUIRED[@]}"; do secrets_set_command "${vault}" "${name}" >&2; done
  secrets_log "optional:"
  secrets_set_command "${vault}" "ALLOWED-EMAILS" >&2
  secrets_log "then run this command again with the same version"
}
