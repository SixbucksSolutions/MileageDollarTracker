#!/usr/bin/env bash
# Makes sure the backup bucket exists and is private, before a deploy.
#
# RFC 2119 keywords; the capitals are load-bearing.
#
# Usage: scripts/ensure-backup-bucket.sh BUCKET
#
# .github/workflows/deploy.yml runs it before "cf deploy", with CLOUDFLARE_API_TOKEN and
# CLOUDFLARE_ACCOUNT_ID set. It:
#   1. Creates the R2 bucket if it is missing.
#   2. Reads its r2.dev URL and its custom domains. If either is public, it turns the r2.dev URL
#      off and removes every custom domain, reads both again to check they are closed, then exits
#      1 saying it found public access and closed it, so that the run fails and the backup code
#      is not deployed. If it cannot close them, it exits 1 saying so.
#   3. Exits 0 only when the bucket exists with its r2.dev URL off and no custom domain.
#
# It MUST fail closed: an error from cf, or an answer whose shape is not the expected one, exits 1.
# cf prints a command's result as JSON on stdout and exits non-zero on any API error. It MUST run
# cf from node_modules ("npx --no"), and MUST NOT print the token or a custom domain's name, from
# its own messages or from cf's: it prints only how many domains it removed, and silences the
# stderr of the one call that names a domain. Every other call names only the bucket. It is safe to run again.
set -euo pipefail

fail() {
	echo "Error: $*" >&2
	exit 1
}

cf() {
	npx --no cf "$@"
}

bucket=${1:-}
[[ $bucket =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || fail "Usage: scripts/ensure-backup-bucket.sh BUCKET"

# 1. Create the bucket if it is missing. The list is filtered to names containing the bucket's,
# and jq then requires an exact match. A bucket that exists but is not listed makes the create
# fail with a conflict, which fails the run rather than passing it.
listed=$(cf r2 buckets list --name-contains "$bucket" --per-page 1000) || fail "Listing the R2 buckets failed."
found=$(jq --arg name "$bucket" '[.buckets[] | select(.name == $name)] | length' <<< "$listed") ||
	fail "The list of R2 buckets is not in the expected form."
if [ "$found" = "0" ]; then
	cf r2 buckets create --name "$bucket" > /dev/null || fail "Creating the R2 bucket ${bucket} failed."
	echo "Created the R2 bucket ${bucket}."
else
	echo "The R2 bucket ${bucket} exists."
fi

# Prints "true" or "false" for the r2.dev URL, or fails.
r2dev_enabled() {
	local managed
	managed=$(cf r2 buckets domains managed get "$bucket") || fail "Reading the bucket's r2.dev URL failed."
	jq -er '.enabled | if type == "boolean" then tostring else error("not a boolean") end' <<< "$managed" ||
		fail "The bucket's r2.dev setting is not in the expected form."
}

# Prints each custom domain's name on its own line, or fails.
custom_domains() {
	local custom
	custom=$(cf r2 buckets domains custom list --bucket-name "$bucket") ||
		fail "Reading the bucket's custom domains failed."
	jq -e '(.domains | type) == "array" and all(.domains[]; (.domain | type) == "string" and (.domain | test("^[A-Za-z0-9.-]+$")))' <<< "$custom" > /dev/null ||
		fail "The bucket's custom domains are not in the expected form."
	jq -r '.domains[].domain' <<< "$custom"
}

# 2. Close any public access.
closed=0
enabled=$(r2dev_enabled)
if [ "$enabled" = "true" ]; then
	cf r2 buckets domains managed replace "$bucket" --enabled false --force > /dev/null ||
		fail "The bucket's r2.dev URL is on, and turning it off failed. The bucket is public."
	echo "Turned off the bucket's r2.dev URL, which was on."
	closed=1
fi

# An assignment from a command substitution that fails stops the script, under set -e.
list=$(custom_domains)
domains=()
[ -z "$list" ] || mapfile -t domains <<< "$list"
removed=0
for domain in "${domains[@]}"; do
	# cf's error on stderr names the request path, which holds the domain, so both streams are
	# silenced and only this fixed message is printed.
	cf r2 buckets domains custom delete "$domain" --bucket-name "$bucket" --force > /dev/null 2>&1 ||
		fail "The bucket has a custom domain, and removing it failed. The bucket is public."
	removed=$((removed + 1))
done
if [ "$removed" -gt 0 ]; then
	echo "Removed ${removed} custom domain(s) from the bucket."
	closed=1
fi

# 3. Check, by reading both again, that the bucket is private.
enabled=$(r2dev_enabled)
[ "$enabled" = "false" ] || fail "The bucket's r2.dev URL is still on. The bucket is public."
list=$(custom_domains)
[ -z "$list" ] || fail "The bucket still has a custom domain. The bucket is public."

if [ "$closed" = "1" ]; then
	fail "Found public access to the R2 bucket ${bucket} and closed it. The run fails so that the backup code is not deployed until someone has looked at how the bucket became public."
fi
echo "The R2 bucket ${bucket} has its r2.dev URL off and no custom domain."
