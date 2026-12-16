#!/usr/bin/env bash
# Makes the server act out a problem, to prove that the alert reaches the operator's email
# (feature 8 research R12, docs/deployment.md#alerts).
#
#   scripts/alert-test.sh <replication|late-reminder|reminder-check|server-errors> <base-url>
#
# Needs the administrator's session cookie, such as "__Secure-better-auth.session_token=...", copied from the
# browser. It is read from a hidden prompt: never from a file or the command line, so it stays out
# of the shell history and the process list. Prints the answer's status only.
set -euo pipefail

kind="${1:-}"
base_url="${2:-}"
case "${kind}" in
  replication | late-reminder | reminder-check | server-errors) ;;
  *)
    echo "Usage: scripts/alert-test.sh <replication|late-reminder|reminder-check|server-errors> <base-url>" >&2
    exit 1
    ;;
esac
if [[ ! "${base_url}" =~ ^https?://[^/[:space:]]+$ ]]; then
  echo "alert-test: the base URL must look like https://muni.example.com, with no path" >&2
  exit 1
fi

read -r -s -p "Administrator session cookie: " cookie
echo >&2
if [[ -z "${cookie}" || "${cookie}" == *'"'* || "${cookie}" == *$'\n'* ]]; then
  echo "alert-test: no usable cookie" >&2
  exit 1
fi

# The cookie goes to curl through its configuration on standard input, not through an argument.
status="$(
  printf 'header = "Cookie: %s"\n' "${cookie}" |
    curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
      --config - \
      --request POST \
      --header "Origin: ${base_url}" \
      --header 'Content-Type: application/json' \
      --data "{\"alert\":\"${kind}\"}" \
      "${base_url}/api/admin/alert-test"
)"
echo "alert-test ${kind}: ${status}"
[[ "${status}" == "204" ]]
