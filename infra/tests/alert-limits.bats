#!/usr/bin/env bats
# The alert rules use the same limits and names as the Usage and health page (feature 8, FR-024),
# and nothing outside calls the app (FR-017, OB-07).

setup() {
  REPO="$(cd "${BATS_TEST_DIRNAME}/../.." && pwd)"
  LIMITS="${REPO}/packages/shared/dist/health-limits.json"
  ALERTS="${REPO}/infra/modules/alerts.bicep"
  [[ -f "${LIMITS}" ]] || skip "build @muni/shared first (pnpm --filter @muni/shared build)"
}

limit() { jq -r ".healthLimits.$1" "${LIMITS}"; }

@test "the backup rule uses the lag limit" {
  grep -q "lag > $(limit backupLagSeconds)" "${ALERTS}"
}

@test "the reminder check rule uses the check window" {
  grep -q "frequency: 'PT5M'" "${ALERTS}"
  grep -q "window: '$(limit reminderCheckWindow)'" "${ALERTS}"
}

@test "the server error rule uses the count and the share" {
  grep -q "failed >= $(limit serverErrorAlertCount)" "${ALERTS}"
  grep -q "failed >= $(limit serverErrorAlertShare) \* all" "${ALERTS}"
}

@test "every muni measurement in the rules is a known name" {
  names="$(jq -r '.metricNames[]' "${LIMITS}")"
  used="$(grep -o '"muni\.[a-z.]*[a-z]"' "${ALERTS}" | tr -d '"' | sort -u)"
  [ -n "${used}" ]
  for name in ${used}; do
    grep -qxF "${name}" <<<"${names}" || { echo "unknown measurement: ${name}"; false; }
  done
}

@test "every rule is stateful" {
  rules="$(grep -c "Microsoft.Insights/scheduledQueryRules" "${ALERTS}")"
  [ "${rules}" -ge 1 ]
  [ "$(grep -c "autoMitigate: true" "${ALERTS}")" -eq "${rules}" ]
}

@test "no outside test calls the app" {
  run grep -rIl "Microsoft.Insights/webtests" "${REPO}/infra" --include='*.bicep'
  [ -z "${output}" ]
}
