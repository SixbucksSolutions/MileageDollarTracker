#!/usr/bin/env bash
# Installs Playwright's WebKit and the system libraries it needs on a GitHub Actions Ubuntu runner,
# without letting a slow package mirror hold the job (card #133).
#
# RFC 2119 keywords; the capitals are load-bearing.
#
# Usage: scripts/install-webkit.sh
#
# "playwright install --with-deps webkit" downloads about 190 MB of packages over one connection to
# the runner's mirror, usually azure.archive.ubuntu.com. In about one run in seven that connection
# was slow, always on Azure's mirror and at worst about 200 kB/s, which is 15 minutes or more. Apt
# does not give up on it, because its own timeout is for a connection that sends nothing. So this
# script downloads the packages in short attempts and installs them only once all of them are there:
#   - Each attempt is a new connection with a time limit. Apt keeps every package that has arrived
#     whole, so an attempt goes on from where the last one stopped.
#   - Every second attempt uses only archive.ubuntu.com. Every slow run on record that this script
#     saved was saved by that change of mirror. That a new connection to the same mirror can be
#     fast was seen once.
#   - The time limits MUST NOT cover the install itself, because a killed dpkg leaves packages half
#     installed. It reads only local files, so a mirror cannot slow it.
#
# Playwright names the packages ("install-deps --dry-run"), so no list of them is kept here, and the
# same command checks at the end that none is missing. This script changes the machine's packages
# and, while it runs, its mirror list, so it SHOULD run only on a runner. On any other machine use
# "npx playwright install --with-deps webkit".
set -euo pipefail

# The seconds each attempt's download may take. A fast connection usually needs 3 to 13. With
# UPDATE_SECONDS for each attempt's package lists, and the 12 seconds that Playwright has needed at
# most to name the packages, the script gives up by itself within 6 minutes. An install after the
# last attempt can end at about 6 minutes 50 seconds. The step's limit in ci.yml, 8 minutes, is the
# backstop, and MUST stay well above both.
DOWNLOAD_SECONDS=(30 60 60 60)
UPDATE_SECONDS=20

# The runner image's own list of mirrors, which its apt sources point to.
MIRRORS=/etc/apt/apt-mirrors.txt
FALLBACK_MIRROR=https://archive.ubuntu.com/ubuntu/

# Sets "packages" to what Playwright's WebKit still needs, by the package lists apt has now. It fails
# if Playwright did not give an answer. Playwright exits 1 both when packages are missing and when it
# fails, and prints apt's output when it fails, so only its exact answers count: status 0 with "All
# system dependencies are installed.", or "Missing system dependencies (N):" and then N names.
find_missing_packages() {
	local output status=0 count
	packages=()
	output=$(npx --no playwright install-deps --dry-run webkit) || status=$?
	if ((status == 0)) && grep -qxF 'All system dependencies are installed.' <<< "$output"; then
		return 0
	fi
	count=$(sed -n 's/^Missing system dependencies (\([0-9]*\)):$/\1/p' <<< "$output")
	mapfile -t packages < <(sed -n '/^Missing system dependencies (/,$ s/^  \([^ ]*\)$/\1/p' <<< "$output")
	if ((status == 1 && ${#packages[@]} > 0)) && [ "$count" = "${#packages[@]}" ]; then
		return 0
	fi
	echo "Playwright did not say which packages are missing. It exited $status and printed:"
	echo "$output"
	return 1
}

original_mirrors=$(mktemp)
if [ -f "$MIRRORS" ]; then
	cp "$MIRRORS" "$original_mirrors"
	trap 'sudo cp "$original_mirrors" "$MIRRORS"; rm -f "$original_mirrors"' EXIT
else
	echo "This runner has no $MIRRORS, so every attempt uses its own mirror."
fi

# Runs one attempt: attempt NUMBER SECONDS. It fails if any package is still to be downloaded, or if
# Playwright did not say which are, and sets "reason" to which of the two it was.
attempt() {
	if [ -f "$MIRRORS" ]; then
		if (($1 % 2 == 0)); then
			echo "$FALLBACK_MIRROR" | sudo tee "$MIRRORS" > /dev/null
		else
			sudo cp "$original_mirrors" "$MIRRORS"
		fi
		echo "Attempt $1 downloads from $(head -n 1 "$MIRRORS")"
	fi
	# Lists that did not arrive are not fatal, because the image carries its own.
	sudo timeout --kill-after=2 "$UPDATE_SECONDS" apt-get update -qq ||
		echo "The package lists did not all arrive within $UPDATE_SECONDS seconds."
	reason="Playwright did not say which packages are missing"
	find_missing_packages || return 1
	((${#packages[@]} == 0)) && return 0
	reason="the Ubuntu mirror did not deliver every package"
	sudo timeout --kill-after=2 "$2" \
		apt-get install -y -q --no-install-recommends --download-only "${packages[@]}"
}

packages=()
reason=
downloaded=false
for index in "${!DOWNLOAD_SECONDS[@]}"; do
	number=$((index + 1))
	if attempt "$number" "${DOWNLOAD_SECONDS[$index]}"; then
		echo "Attempt $number has every package, $SECONDS seconds after the start."
		downloaded=true
		break
	fi
	echo "Attempt $number failed, $SECONDS seconds after the start, because $reason."
done
if [ "$downloaded" = false ]; then
	echo "::error::WebKit's packages were not downloaded in ${#DOWNLOAD_SECONDS[@]} attempts. The last one failed because $reason."
	exit 1
fi

if ((${#packages[@]} > 0)); then
	sudo apt-get install -y -q --no-install-recommends --no-download "${packages[@]}"
fi
# This fails the step if Playwright still misses a package.
npx --no playwright install-deps --dry-run webkit

# The browser itself comes from Playwright's own servers, unless ci.yml's cache restored it.
npx --no playwright install webkit
