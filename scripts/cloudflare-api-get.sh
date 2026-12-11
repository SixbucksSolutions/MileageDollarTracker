#!/usr/bin/env bash
# Prints the "result" of one GET to the Cloudflare API, as compact JSON.
#
# RFC 2119 keywords; the capitals are load-bearing.
#
# Usage: scripts/cloudflare-api-get.sh PATH
#   PATH is relative to /client/v4/accounts/{account_id}, such as /workers/subdomain.
#
# It reads CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from the environment, and
# .github/workflows/deploy.yml and export-check.yml call it. It MUST NOT print the token: the
# token goes to curl in a header file, never in a command line, and a failure prints only the HTTP
# status and the API's error messages.
set -euo pipefail

fail() {
	echo "Error: $*" >&2
	exit 1
}

path=${1:-}
[[ $path == /* ]] || fail "Usage: scripts/cloudflare-api-get.sh PATH"
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || fail "The CLOUDFLARE_API_TOKEN secret is not set."
[[ ${CLOUDFLARE_ACCOUNT_ID:-} =~ ^[0-9a-f]{32}$ ]] || fail "CLOUDFLARE_ACCOUNT_ID is not a 32-character hex account id."

auth_header=$(mktemp)
response=$(mktemp)
trap 'rm -f "$auth_header" "$response"' EXIT
printf 'Authorization: Bearer %s\n' "$CLOUDFLARE_API_TOKEN" > "$auth_header"

status=$(curl --silent --show-error --max-time 60 --output "$response" --write-out '%{http_code}' \
	--header "@${auth_header}" --header 'Accept: application/json' \
	"https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}${path}") ||
	fail "curl failed for GET ${path}."
jq -e . "$response" > /dev/null 2>&1 || fail "GET ${path} returned HTTP ${status} with a body that is not JSON."
if [[ ! $status =~ ^2 ]] || [ "$(jq -r '.success // false' "$response")" != "true" ]; then
	echo "Error: GET ${path} failed with HTTP ${status}." >&2
	jq -r '(.errors // [])[] | "Cloudflare error \(.code): \(.message)"' "$response" >&2
	exit 1
fi
jq -c '.result' "$response"
