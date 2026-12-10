#!/usr/bin/env bash
# Point-in-time restore of an installation's database (FR-016, research R19).
# Contract: specs/001-deployable-skeleton/contracts/restore-command.md
#
#   infra/restore.sh --settings <file> --timestamp <RFC 3339 time> [--yes]
#
# Exit codes: 0 restored, 1 a check failed or the operator declined and nothing was changed,
# 2 the restore failed after the app was stopped.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "${script_dir}/.." && pwd)"
# shellcheck source=lib/settings.sh
source "${script_dir}/lib/settings.sh"

readonly deployment_name="muni"
# az containerapp is a CLI extension. Install it when needed, without a prompt.
export AZURE_EXTENSION_USE_DYNAMIC_INSTALL=yes_without_prompt
readonly lock_blob="writer.lock"
readonly retention_days=30

log() { echo "restore: $*" >&2; }
check_failed() {
  log "$*"
  log "nothing was changed"
  exit 1
}

usage() {
  cat >&2 <<'EOF'
Usage: infra/restore.sh --settings <file> --timestamp <time> [--yes]

  --settings <file>   the installation's settings file
  --timestamp <time>  restore to this time, RFC 3339 with a time zone, e.g. 2026-12-09T14:30:00Z
  --yes               do not ask before stopping the app
EOF
}

settings_file=""
timestamp=""
assume_yes=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --settings)
      settings_file="${2:-}"
      shift 2 || true
      ;;
    --timestamp)
      timestamp="${2:-}"
      shift 2 || true
      ;;
    --yes) assume_yes=true && shift ;;
    -h | --help) usage && exit 0 ;;
    *)
      usage
      check_failed "unknown argument: $1"
      ;;
  esac
done
if [[ -z "${settings_file}" || -z "${timestamp}" ]]; then
  usage
  check_failed "--settings and --timestamp are required"
fi

for tool in az jq curl sha256sum date; do
  command -v "${tool}" >/dev/null 2>&1 || check_failed "${tool} is required; Azure Cloud Shell has it"
done

# --- Check 1: settings ----------------------------------------------------------------------------
settings_load "${settings_file}" || check_failed "fix the settings file and run the command again"
subscription="$(settings_get subscriptionId)"
resource_group="$(settings_get resourceGroup)"

# --- Check 2: the timestamp ---------------------------------------------------------------------
readonly rfc3339='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$'
[[ "${timestamp}" =~ ${rfc3339} ]] ||
  check_failed "--timestamp must be RFC 3339 with a time zone, for example 2026-12-09T14:30:00Z"
target_epoch="$(date -u -d "${timestamp}" +%s 2>/dev/null)" ||
  check_failed "--timestamp is not a valid time"
now_epoch="$(date -u +%s)"
((target_epoch <= now_epoch)) || check_failed "--timestamp is in the future"
((target_epoch >= now_epoch - retention_days * 86400)) ||
  check_failed "--timestamp is more than ${retention_days} days ago; the backup keeps ${retention_days} days"
target_utc="$(date -u -d "@${target_epoch}" +%Y-%m-%dT%H:%M:%SZ)"

# --- Check 3: subscription and resource group ----------------------------------------------------
az_() { az "$@" --subscription "${subscription}" --only-show-errors; }
az account show --subscription "${subscription}" --only-show-errors >/dev/null 2>&1 ||
  check_failed "the signed-in account cannot use subscription ${subscription}; run az login"
az_ group show --name "${resource_group}" >/dev/null 2>&1 ||
  check_failed "resource group ${resource_group} does not exist"

# --- Check 4: the installation ---------------------------------------------------------------------
outputs="$(az_ deployment group show --resource-group "${resource_group}" --name "${deployment_name}" \
  --query properties.outputs -o json 2>/dev/null)" ||
  check_failed "no Muni installation in ${resource_group}; run infra/deploy.sh first"
output() { jq -r --arg k "$1" '.[$k].value // ""' <<<"${outputs}"; }
storage_account="$(output storageAccountName)"
container="$(output storageContainerName)"
container_app="$(output containerAppName)"
[[ -n "${storage_account}" && -n "${container}" && -n "${container_app}" ]] ||
  check_failed "the deployment ${deployment_name} lacks the outputs this command needs; deploy a newer release first"

# --- Check 5: access to the backup -------------------------------------------------------------------
blob_() { az_ storage blob "$@" --account-name "${storage_account}" --container-name "${container}" --auth-mode login; }
az_ storage blob list --account-name "${storage_account}" --container-name "${container}" \
  --auth-mode login --num-results 1 -o none 2>/dev/null ||
  check_failed "cannot read the backup in ${storage_account}; you need the role Storage Blob Data Contributor on it"

# --- Check 6: Litestream -----------------------------------------------------------------------------
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
"${repo_root}/apps/server/scripts/install-litestream.sh" "${work}/litestream" >/dev/null ||
  check_failed "could not download Litestream"

revision="$(az_ containerapp revision list --name "${container_app}" --resource-group "${resource_group}" \
  --query "[?properties.active].name | [0]" -o tsv)"
[[ -n "${revision}" ]] || check_failed "${container_app} has no active revision"

log "this restores ${storage_account}/${container} to ${target_utc}"
log "the app ${container_app} is unavailable while it runs, typically a few minutes"
if [[ "${assume_yes}" != true ]]; then
  read -r -p "restore: continue? [y/N] " answer
  [[ "${answer}" == [yY] || "${answer}" == [yY][eE][sS] ]] || check_failed "cancelled"
fi

# From here on, the app is stopped: report how to start it again on failure.
lease_id=""
restore_failed() {
  log "$*"
  if [[ -n "${lease_id}" ]]; then
    blob_ lease release --blob-name "${lock_blob}" --lease-id "${lease_id}" >/dev/null 2>&1 || true
  fi
  log "the revision ${revision} is deactivated. When the cause is fixed, run this command again, or"
  log "start the app without restoring with:"
  log "  az containerapp revision activate --revision ${revision} --name ${container_app} --resource-group ${resource_group} --subscription ${subscription}"
  exit 2
}

# 1. Stop the app. Its instance makes a final sync and releases the writer lease.
log "deactivating revision ${revision}"
az_ containerapp revision deactivate --revision "${revision}" --name "${container_app}" \
  --resource-group "${resource_group}" -o none || restore_failed "could not deactivate ${revision}"

# 2. Wait for the writer lease to be free; break it if its holder is gone (ADR-022).
lease_state() {
  blob_ show --name "${lock_blob}" --query "properties.lease.state" -o tsv 2>/dev/null || echo "missing"
}
deadline=$((SECONDS + 90))
while [[ "$(lease_state)" == "leased" ]] && ((SECONDS < deadline)); do
  sleep 3
done
if [[ "$(lease_state)" == "leased" ]]; then
  log "the writer lease is still held after 90 s; breaking it"
  blob_ lease break --blob-name "${lock_blob}" --lease-break-period 0 -o none ||
    restore_failed "could not break the writer lease"
fi
if [[ "$(lease_state)" == "missing" ]]; then
  blob_ upload --name "${lock_blob}" --data "" --overwrite false -o none 2>/dev/null || true
fi

# 3. Take the writer lease, so no instance writes while the backup changes.
holder="restore-$(cat /proc/sys/kernel/random/uuid)"
lease_id="$(blob_ lease acquire --blob-name "${lock_blob}" --lease-duration 60 -o tsv)" ||
  restore_failed "could not take the writer lease"
blob_ metadata update --name "${lock_blob}" --lease-id "${lease_id}" --metadata \
  holder="${holder}" holder_version=restore state=active updated_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)" -o none ||
  restore_failed "could not record the restore on the writer lease"

# 4. Restore to the time, then write it back as the newest state (research R19).
cat >"${work}/litestream.yml" <<EOF
snapshot:
  interval: 24h
  retention: 720h
dbs:
  - path: ${work}/muni.db
    replica:
      type: abs
      account-name: ${storage_account}
      bucket: ${container}
      path: db
EOF
log "restoring to ${target_utc}"
"${work}/litestream" restore -config "${work}/litestream.yml" -timestamp "${target_utc}" "${work}/muni.db" ||
  restore_failed "litestream restore failed; the backup was not changed"
blob_ lease renew --blob-name "${lock_blob}" --lease-id "${lease_id}" -o none ||
  restore_failed "lost the writer lease before writing the backup; the backup was not changed"
log "writing the restored database to the backup as its newest state"
"${work}/litestream" replicate -once -force-snapshot -config "${work}/litestream.yml" ||
  restore_failed "litestream could not write the restored database to the backup"

# 5. Release the lease, and start the app again. It restores the newest state on start.
blob_ metadata update --name "${lock_blob}" --lease-id "${lease_id}" --metadata \
  holder="${holder}" holder_version=restore state=released updated_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)" -o none || true
blob_ lease release --blob-name "${lock_blob}" --lease-id "${lease_id}" -o none ||
  log "warning: could not release the writer lease; the app takes it over on start"
lease_id=""

log "activating revision ${revision}"
az_ containerapp revision activate --revision "${revision}" --name "${container_app}" \
  --resource-group "${resource_group}" -o none || restore_failed "could not activate ${revision}"

log "restored to ${target_utc}; the app restores this state on its next start"
