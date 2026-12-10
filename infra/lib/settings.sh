#!/usr/bin/env bash
# Validation of the installation settings file (specs/001-deployable-skeleton/contracts/settings-file.md).
# Source this file; it defines functions only. Needs jq.
#
#   settings_load <file>   validates the file; on success sets SETTINGS to the JSON with defaults
#   settings_get <field>   prints one field of SETTINGS
#
# Messages name the fields that are wrong, never their values: alertEmail is personal data, and the
# pipeline's logs are public.

# EU/EEA Azure regions (HO-05, NF-12).
SETTINGS_EU_REGIONS=(
  austriaeast belgiumcentral denmarkeast finlandcentral francecentral francesouth germanynorth
  germanywestcentral greececentral italynorth northeurope norwayeast norwaywest polandcentral
  spaincentral swedencentral swedensouth westeurope
)

SETTINGS=""

settings_load() {
  local file="$1"
  if [[ -z "${file}" ]]; then
    echo "settings: no settings file given" >&2
    return 1
  fi
  if [[ ! -f "${file}" || ! -r "${file}" ]]; then
    echo "settings: cannot read the settings file ${file}" >&2
    return 1
  fi
  if ! jq -e 'type == "object"' "${file}" >/dev/null 2>&1; then
    echo "settings: ${file} is not a JSON object" >&2
    return 1
  fi

  local regions problems
  regions="$(printf '%s\n' "${SETTINGS_EU_REGIONS[@]}" | jq -R . | jq -s .)"
  problems="$(jq -r --argjson regions "${regions}" -f /dev/stdin "${file}" <<'JQ'
def known: ["subscriptionId","resourceGroup","location","environmentName","customDomain","alertEmail","budgetAmount","image"];
def str($f): (.[$f] | type) == "string";
def need($f; $rule; $message):
  if has($f) | not then "\($f): is required"
  elif ($rule | not) then "\($f): \($message)"
  else empty end;
def may($f; $rule; $message):
  if has($f) and (.[$f] != null) and ($rule | not) then "\($f): \($message)" else empty end;

(keys - known | .[] | "\(.): is not a known field"),
need("subscriptionId"; str("subscriptionId") and (.subscriptionId | test("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")); "must be a GUID"),
need("resourceGroup"; str("resourceGroup") and (.resourceGroup | test("^[-\\w._()]{1,89}[-\\w_()]$")); "must be a valid resource group name"),
need("location"; str("location") and (.location as $l | $regions | index($l) != null); "must be an EU/EEA Azure region, one of: \($regions | join(", "))"),
need("environmentName"; str("environmentName") and (.environmentName | test("^[a-z0-9]{3,12}$")); "must be 3-12 lowercase letters and digits"),
need("alertEmail"; str("alertEmail") and (.alertEmail | test("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")); "must be an email address"),
may("customDomain"; str("customDomain") and (.customDomain | . == "" or test("^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$")); "must be empty or a lowercase hostname such as app.example.com"),
may("budgetAmount"; (.budgetAmount | type) == "number" and .budgetAmount > 0; "must be a number greater than 0"),
may("image"; str("image") and (.image | test("^[a-z0-9]+([._-][a-z0-9]+)*(:[0-9]+)?(/[a-z0-9]+([._-][a-z0-9]+)*)+$")); "must be an image name without a tag, such as ghcr.io/owner/muniapp")
JQ
)" || {
    echo "settings: could not check ${file}" >&2
    return 1
  }

  if [[ -n "${problems}" ]]; then
    echo "settings: ${file} is not valid:" >&2
    while IFS= read -r line; do echo "  - ${line}" >&2; done <<<"${problems}"
    return 1
  fi

  SETTINGS="$(jq -c '{
      customDomain: "",
      budgetAmount: 100,
      image: "ghcr.io/pettersh/muniapp"
    } + with_entries(select(.value != null))' "${file}")"
}

settings_get() {
  jq -r --arg f "$1" '.[$f] | tostring' <<<"${SETTINGS}"
}
