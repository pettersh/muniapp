#!/usr/bin/env bash
# The one deploy command for every installation (ADR-021).
# Contract: specs/001-deployable-skeleton/contracts/deploy-command.md, with check 7 (the sign-in
# secrets) from specs/002-sign-in-and-access/contracts/deploy-command.md
#
#   infra/deploy.sh --settings <file> --version <version> [--what-if] [--allow-older] [--json]
#
# Exit codes: 0 deployed and healthy, 1 a check failed and nothing was changed, 2 the deployment
# failed, 3 deployed but not healthy with the requested version within 10 minutes.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "${script_dir}/.." && pwd)"
# shellcheck source=lib/settings.sh
source "${script_dir}/lib/settings.sh"
# shellcheck source=lib/secrets.sh
source "${script_dir}/lib/secrets.sh"

readonly deployment_name="muni"
# az containerapp is a CLI extension. Install it when needed, also where nobody can answer a prompt.
export AZURE_EXTENSION_USE_DYNAMIC_INSTALL=yes_without_prompt
readonly health_timeout_seconds="${MUNI_HEALTH_TIMEOUT_SECONDS:-600}"
readonly health_interval_seconds="${MUNI_HEALTH_INTERVAL_SECONDS:-10}"

log() { echo "deploy: $*" >&2; }
check_failed() {
  log "$*"
  log "nothing was changed"
  exit 1
}
deploy_failed() {
  log "$*"
  exit 2
}

usage() {
  cat >&2 <<'EOF'
Usage: infra/deploy.sh --settings <file> --version <version> [--what-if] [--allow-older] [--json]

  --settings <file>    the installation's settings file (see infra/settings.example.json)
  --version <version>  a release (muniapp-YYYY-MM-DD_HHmm) or sha-<commit>
  --what-if            show what would change, and change nothing
  --allow-older        allow deploying a release older than the one running
  --json               print a JSON summary on stdout
EOF
}

settings_file=""
version=""
what_if=false
allow_older=false
json=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --settings)
      settings_file="${2:-}"
      shift 2 || true
      ;;
    --version)
      version="${2:-}"
      shift 2 || true
      ;;
    --what-if) what_if=true && shift ;;
    --allow-older) allow_older=true && shift ;;
    --json) json=true && shift ;;
    -h | --help) usage && exit 0 ;;
    *)
      usage
      check_failed "unknown argument: $1"
      ;;
  esac
done

if [[ -z "${settings_file}" || -z "${version}" ]]; then
  usage
  check_failed "--settings and --version are required"
fi

readonly release_pattern='^muniapp-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}(-[0-9]+)?$'
readonly sha_pattern='^sha-[0-9a-f]{40}$'
if [[ "${version}" =~ ${release_pattern} ]]; then
  version_kind="release"
elif [[ "${version}" =~ ${sha_pattern} ]]; then
  version_kind="sha"
else
  check_failed "--version must be a release (muniapp-YYYY-MM-DD_HHmm) or sha-<40-character commit>"
fi

for tool in az git jq curl; do
  command -v "${tool}" >/dev/null 2>&1 || check_failed "${tool} is required; Azure Cloud Shell has it"
done

# --- Check 1: the settings file ------------------------------------------------------------------
settings_load "${settings_file}" || check_failed "fix the settings file and run the command again"
subscription="$(settings_get subscriptionId)"
resource_group="$(settings_get resourceGroup)"
location="$(settings_get location)"
environment_name="$(settings_get environmentName)"
custom_domain="$(settings_get customDomain)"
image="$(settings_get image)"
budget_amount="$(jq -r '.budgetAmount | ceil' <<<"${SETTINGS}")"
container_app="ca-muni-${environment_name}"
managed_environment="cae-muni-${environment_name}"
budget_name="budget-muni-${environment_name}"

# --- Check 2: subscription and resource group ----------------------------------------------------
az_() { az "$@" --subscription "${subscription}" --only-show-errors; }

az account show --subscription "${subscription}" --only-show-errors >/dev/null 2>&1 ||
  check_failed "the signed-in account cannot use subscription ${subscription}; run az login"
az_ group show --name "${resource_group}" >/dev/null 2>&1 ||
  check_failed "resource group ${resource_group} does not exist; create it first (docs/deployment.md)"

# --- Check 3: the checkout matches the version ---------------------------------------------------
if [[ "${version_kind}" == "release" ]]; then
  git -C "${repo_root}" tag --points-at HEAD | grep -qxF "${version}" ||
    check_failed "the checkout is not at release ${version}; run: git checkout ${version}"
else
  head="$(git -C "${repo_root}" rev-parse HEAD)"
  [[ "sha-${head}" == "${version}" ]] ||
    check_failed "the checkout is at ${head:0:12}, not at ${version}; check out that commit"
fi

# --- Check 4: no local changes in infra/ ---------------------------------------------------------
if [[ -n "$(git -C "${repo_root}" status --porcelain -- infra/)" ]]; then
  check_failed "infra/ has local changes; the infrastructure must match ${version}"
fi

# --- Check 5: the image exists ------------------------------------------------------------------
# Anonymous pull access, as Container Apps has: Docker registry API v2 with a bearer token.
image_exists() {
  local registry="${image%%/*}" repository="${image#*/}" headers status realm service token
  local manifest="https://${registry}/v2/${repository}/manifests/${version}"
  local accept="application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json"
  headers="$(curl -sS -I -H "Accept: ${accept}" "${manifest}" | tr -d '\r')" || return 1
  status="$(awk 'toupper($1) ~ /^HTTP/ { code = $2 } END { print code }' <<<"${headers}")"
  if [[ "${status}" == "401" ]]; then
    realm="$(grep -i '^www-authenticate:' <<<"${headers}" | sed -n 's/.*realm="\([^"]*\)".*/\1/p')"
    service="$(grep -i '^www-authenticate:' <<<"${headers}" | sed -n 's/.*service="\([^"]*\)".*/\1/p')"
    [[ -n "${realm}" ]] || return 1
    token="$(curl -fsS -G 2>/dev/null "${realm}" --data-urlencode "service=${service}" \
      --data-urlencode "scope=repository:${repository}:pull" | jq -r '.token // .access_token // empty')" || return 1
    [[ -n "${token}" ]] || return 1
    status="$(curl -sS -o /dev/null -w '%{http_code}' -I -H "Accept: ${accept}" \
      -H "Authorization: Bearer ${token}" "${manifest}")" || return 1
  fi
  [[ "${status}" == "200" ]]
}
image_exists ||
  check_failed "the image ${image}:${version} cannot be pulled anonymously; is it published and public?"

# --- Check 6: not older than what runs -----------------------------------------------------------
running_version="$(az_ containerapp show --name "${container_app}" --resource-group "${resource_group}" \
  --query "properties.template.containers[0].env[?name=='APP_VERSION'].value | [0]" -o tsv 2>/dev/null || true)"
if [[ "${version_kind}" == "release" && "${running_version}" =~ ${release_pattern} ]]; then
  if [[ "$(printf '%s\n%s\n' "${version}" "${running_version}" | LC_ALL=C sort | tail -n 1)" != "${version}" ]]; then
    if [[ "${allow_older}" != true ]]; then
      check_failed "${version} is older than the running ${running_version}; older code may not work with the newer database. Use --allow-older only if the release notes say it is safe."
    fi
    log "warning: deploying ${version}, which is older than the running ${running_version}"
  fi
fi

# --- Check 7: the sign-in and push secrets -------------------------------------------------------
# Names and update times only, never values. Sets SIGN_IN_STATE, PUSH_STATE, SIGN_IN_SECRETS and
# SECRETS_STAMP.
secrets_check "${subscription}" "${resource_group}" "${container_app}" ||
  check_failed "the sign-in or push secrets in Key Vault are incomplete"

# --- Deploy --------------------------------------------------------------------------------------
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

# A budget's start date cannot be changed once it exists.
budget_start="$(az rest --method get --only-show-errors \
  --url "https://management.azure.com/subscriptions/${subscription}/resourceGroups/${resource_group}/providers/Microsoft.Consumption/budgets/${budget_name}?api-version=2023-11-01" \
  --query "properties.timePeriod.startDate" -o tsv 2>/dev/null || true)"
if [[ -z "${budget_start}" ]]; then
  budget_start="$(date -u +%Y-%m-01)"
fi

# A deleted Key Vault keeps its name for 90 days; recover it instead of colliding with it.
key_vault_recover=false
if [[ -z "$(az_ keyvault list --resource-group "${resource_group}" --query "[?tags.app=='muni'].name" -o tsv 2>/dev/null || true)" ]]; then
  deleted="$(az_ keyvault list-deleted --resource-type vault \
    --query "[?properties.tags.app=='muni' && properties.tags.environment=='${environment_name}' && contains(properties.vaultId, '/resourceGroups/${resource_group}/')].name" \
    -o tsv 2>/dev/null || true)"
  if [[ -n "${deleted}" ]]; then
    log "recovering the deleted Key Vault ${deleted}"
    key_vault_recover=true
  fi
fi

# The custom domain needs two passes the first time: add it and create its certificate, then bind
# it (research R7). Once the certificate exists, one pass binds it.
domain_stages=(none)
if [[ -n "${custom_domain}" ]]; then
  certificates="$(az_ containerapp env certificate list --name "${managed_environment}" \
    --resource-group "${resource_group}" --managed-certificates-only \
    --query "[?properties.subjectName=='${custom_domain}' && properties.provisioningState=='Succeeded'] | length(@)" \
    -o tsv 2>/dev/null || echo 0)"
  if [[ "${certificates:-0}" -gt 0 ]]; then
    domain_stages=(bound)
  else
    domain_stages=(certificate bound)
  fi
fi

write_parameters() {
  jq -n \
    --arg location "${location}" \
    --arg environmentName "${environment_name}" \
    --arg image "${image}" \
    --arg appVersion "${version}" \
    --arg customDomain "${custom_domain}" \
    --arg domainStage "$1" \
    --arg alertEmail "$(settings_get alertEmail)" \
    --argjson budgetAmount "${budget_amount}" \
    --arg budgetStartDate "${budget_start}" \
    --argjson keyVaultRecover "${key_vault_recover}" \
    --argjson signInSecrets "${SIGN_IN_SECRETS}" \
    --arg secretsStamp "${SECRETS_STAMP}" \
    '{
      "$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#",
      contentVersion: "1.0.0.0",
      parameters: ($ARGS.named | with_entries(.value = { value: .value }))
    }' >"${work}/parameters.json"
  chmod 600 "${work}/parameters.json"
}

if [[ "${what_if}" == true ]]; then
  write_parameters "${domain_stages[-1]}"
  log "what-if for ${version} in ${resource_group}; nothing will be changed"
  log "sign-in: ${SIGN_IN_STATE}; push: ${PUSH_STATE}; Key Vault secrets referenced: $(jq -r 'if length == 0 then "none" else join(", ") end' <<<"${SIGN_IN_SECRETS}")"
  log "alerts: on, sent to the alert email address"
  az_ deployment group what-if --resource-group "${resource_group}" --name "${deployment_name}" \
    --template-file "${script_dir}/main.bicep" --parameters "@${work}/parameters.json" >&2 ||
    deploy_failed "what-if failed"
  exit 0
fi

print_dns_records() {
  local verification_id="$1" fqdn="$2" static_ip="$3" domain="${custom_domain:-<your domain>}"
  log "to use your own domain, create these DNS records, set customDomain and run this command again:"
  log "  TXT    asuid.${domain}    ${verification_id}"
  if [[ -n "${custom_domain}" && "$(tr -cd '.' <<<"${custom_domain}" | wc -c)" -eq 1 ]]; then
    log "  A      ${domain}    ${static_ip}"
  else
    log "  CNAME  ${domain}    ${fqdn}"
  fi
}

# Waits until the managed certificate for the domain is issued, at most 10 minutes.
wait_for_certificate() {
  local deadline=$((SECONDS + 600)) state=""
  while ((SECONDS < deadline)); do
    state="$(az_ containerapp env certificate list --name "${managed_environment}" \
      --resource-group "${resource_group}" --managed-certificates-only \
      --query "[?properties.subjectName=='${custom_domain}'].properties.provisioningState | [0]" \
      -o tsv 2>/dev/null || true)"
    case "${state}" in
      Succeeded) return 0 ;;
      Failed | Canceled) return 1 ;;
    esac
    sleep 15
  done
  return 1
}

outputs=""
for stage in "${domain_stages[@]}"; do
  write_parameters "${stage}"
  log "deploying ${version} to ${resource_group} (domain: ${stage})"
  if ! outputs="$(az_ deployment group create --resource-group "${resource_group}" \
    --name "${deployment_name}" --template-file "${script_dir}/main.bicep" \
    --parameters "@${work}/parameters.json" --query properties.outputs -o json)"; then
    if [[ "${stage}" == "certificate" ]]; then
      outputs="$(az_ deployment group show --resource-group "${resource_group}" \
        --name "${deployment_name}" --query properties.outputs -o json 2>/dev/null || echo '{}')"
      print_dns_records \
        "$(jq -r '.customDomainVerificationId.value // "<see the Container Apps environment>"' <<<"${outputs}")" \
        "$(jq -r '.fqdn.value // "<the app address>"' <<<"${outputs}")" \
        "$(jq -r '.staticIp.value // "<the environment IP>"' <<<"${outputs}")"
      deploy_failed "the certificate for ${custom_domain} could not be created; check the DNS records above"
    fi
    deploy_failed "the deployment failed; see the error above"
  fi
  if [[ "${stage}" == "certificate" ]]; then
    log "waiting for the certificate for ${custom_domain}"
    wait_for_certificate ||
      deploy_failed "the certificate for ${custom_domain} was not issued; check the DNS records and run this command again"
  fi
done

output() { jq -r --arg k "$1" '.[$k].value // ""' <<<"${outputs}"; }
fqdn="$(output fqdn)"
url="$(output url)"
verification_id="$(output customDomainVerificationId)"

# --- Wait until healthy with the requested version ------------------------------------------------
log "waiting for https://${fqdn}/health to report ${version}"
deadline=$((SECONDS + health_timeout_seconds))
healthy=false
while ((SECONDS < deadline)); do
  body="$(curl -fsS --max-time 30 "https://${fqdn}/health" 2>/dev/null || true)"
  if [[ -n "${body}" ]] && jq -e --arg v "${version}" '.status == "ok" and .version == $v' <<<"${body}" >/dev/null 2>&1; then
    healthy=true
    break
  fi
  sleep "${health_interval_seconds}"
done

log "address: ${url}"
log "version: ${version}"
if [[ "${domain_stages[-1]}" != "bound" ]]; then
  print_dns_records "${verification_id}" "${fqdn}" "$(output staticIp)"
fi
log "sign-in: ${SIGN_IN_STATE}"
if [[ "${SIGN_IN_STATE}" != "configured" ]]; then
  SECRETS_VAULT="${SECRETS_VAULT:-$(output keyVaultName)}"
  secrets_print_next_steps
fi
log "push: ${PUSH_STATE}"
if [[ "${PUSH_STATE}" != "configured" ]]; then
  SECRETS_VAULT="${SECRETS_VAULT:-$(output keyVaultName)}"
  secrets_print_push_next_steps
fi
log "alerts: on, sent to the alert email address"
if [[ "${json}" == true ]]; then
  jq -n --arg version "${version}" --arg url "${url}" --arg id "${verification_id}" \
    --arg signIn "${SIGN_IN_STATE}" \
    '{ version: $version, url: $url, domainVerificationId: $id, signIn: $signIn }'
fi

if [[ "${healthy}" != true ]]; then
  log "deployed, but ${version} did not report healthy within $((health_timeout_seconds / 60)) minutes"
  exit 3
fi
log "deployed and healthy"
