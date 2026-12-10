#!/usr/bin/env bats
# The condition on the deploy identity's role assignment rights (research R22) must allow
# exactly the roles the template assigns, or the pipeline's deploy fails.

setup() {
  REPO="$(cd "${BATS_TEST_DIRNAME}/../.." && pwd)"
  GUID="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
}

@test "the condition allows exactly the roles the template assigns" {
  template="$(grep -ohE "'${GUID}'" "${REPO}"/infra/main.bicep "${REPO}"/infra/modules/*.bicep | tr -d "'" | sort -u)"
  condition="$(grep -oE "${GUID}" "${REPO}/infra/deploy-identity-condition.txt" | sort -u)"
  [ -n "${template}" ]
  if [ "${template}" != "${condition}" ]; then
    echo "The template assigns:"
    echo "${template}"
    echo "infra/deploy-identity-condition.txt allows:"
    echo "${condition}"
    echo "Update the condition, and add an Upgrade-Note to the commit: the main installation's"
    echo "deploy identity needs the new condition before the deploy (docs/deployment.md)."
    return 1
  fi
}

@test "the condition limits both creating and deleting role assignments" {
  file="${REPO}/infra/deploy-identity-condition.txt"
  [ "$(grep -c "roleAssignments/write" "${file}")" -eq 1 ]
  [ "$(grep -c "roleAssignments/delete" "${file}")" -eq 1 ]
  [ "$(grep -c "PrincipalType\] ForAnyOfAnyValues:StringEqualsIgnoreCase {'ServicePrincipal'}" "${file}")" -eq 2 ]
}
