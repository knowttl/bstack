#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
root=$PWD

if [ "$#" -gt 0 ]; then
	echo 'usage: scripts/setup.sh'
	echo 'Installs the declared tools and locked libraries for this checkout, then runs a quick check.'
	[ "$1" = --help ] || [ "$1" = -h ] || exit 2
	exit 0
fi

ready=no
if scripts/with-tools.sh --check >/dev/null 2>&1; then ready=yes; fi

missing=()
for command in @PREREQUISITES@; do
	command -v "$command" >/dev/null || missing+=("$command")
done
if [ "$ready" = no ]; then
	for command in tar gzip; do
		command -v "$command" >/dev/null || missing+=("$command")
	done
	command -v curl >/dev/null || command -v wget >/dev/null || missing+=('curl or wget')
	command -v sha256sum >/dev/null || command -v shasum >/dev/null || missing+=('sha256sum or shasum')
fi
if [ "${#missing[@]}" -gt 0 ]; then
	echo 'setup: nothing was installed because these are missing:' >&2
	printf '  - %s\n' "${missing[@]}" >&2
	echo 'setup: install them, then run scripts/setup.sh again' >&2
	exit 1
fi

if [ "$ready" = no ]; then
	echo 'setup: installing the tools declared in mise.toml, verified against mise.lock'
	names=$(scripts/with-tools.sh --list)
	tools=()
	while IFS= read -r tool; do tools+=("$tool"); done <<<"$names"
	env -u MISE_VERSION MISE_SAFE=1 MISE_YES=1 bash bin/mise install --locked "${tools[@]}"
fi
echo 'setup: tools'
scripts/with-tools.sh --check

echo 'setup: installing locked libraries'
export UV_PYTHON_DOWNLOADS=never UV_PYTHON_PREFERENCE=only-system
@LIBRARIES@

echo 'setup: quick check'
@QUICK_CHECK@

echo 'setup: ready. Run host commands as scripts/with-tools.sh COMMAND'
