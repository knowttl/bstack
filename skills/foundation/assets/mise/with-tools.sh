#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
minimum_mise=2026.11.6
from_mise=' '

usage() {
	cat <<'EOF'
usage: scripts/with-tools.sh COMMAND [ARG...]
       scripts/with-tools.sh --print-path
       scripts/with-tools.sh --check
       scripts/with-tools.sh --list

Runs COMMAND with the exact tool versions declared in mise.toml.
Tools already on PATH are used as they are. Otherwise the ones mise has installed are put first.
Nothing is downloaded. If a declared version is not available, COMMAND does not run.
EOF
}

declared() {
	awk '
		/^[ \t]*\[/ { inside = ($0 ~ /^[ \t]*\[[ \t]*tools[ \t]*\][ \t]*(#.*)?$/); next }
		!inside || /^[ \t]*(#.*)?$/ { next }
		{
			line = $0
			sub(/[ \t]*#.*$/, "", line)
			if (line !~ /^[ \t]*("[^"]+"|[A-Za-z0-9_-]+)[ \t]*=[ \t]*"[0-9]+\.[0-9]+\.[0-9]+"[ \t]*$/) { print "with-tools: mise.toml line " NR " is not an exact tool version" > "/dev/stderr"; bad = 1; exit 1 }
			gsub(/[ \t"]/, "", line)
			at = index(line, "=")
			print substr(line, 1, at - 1) " " substr(line, at + 1)
			count++
		}
		END { if (!bad && !count) { print "with-tools: mise.toml declares no tools" > "/dev/stderr"; exit 1 } }
	' "$root/mise.toml"
}

version_of() {
	local path
	path=$(command -v "$1") || return 0
	case $path in */mise/shims/*) return 0 ;; esac
	case $(readlink "$path" 2>/dev/null || true) in mise | */mise) return 0 ;; esac
	"$@" 2>/dev/null </dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1
}

found() (
	cd /
	export MISE_SAFE=1 MISE_OFFLINE=1 COREPACK_ENABLE_NETWORK=0 GOTOOLCHAIN=local RUSTUP_AUTO_INSTALL=0
	case $1 in
	python)
		plain=$(version_of python3 --version)
		minor=$(version_of "python${2%.*}" --version)
		if [ "$plain" = "$minor" ]; then
			echo "$plain"
		else
			echo "${plain:-nothing} as python3 and ${minor:-nothing} as python${2%.*}"
		fi
		;;
	go | golang) version_of go version ;;
	nodejs) version_of node --version ;;
	rust) version_of rustc --version ;;
	*) version_of "${1##*[:/]}" --version ;;
	esac || true
)

problems() {
	local tool want have
	while read -r tool want; do
		case $from_mise in *" $tool "*) continue ;; esac
		have=$(found "$tool" "$want")
		[ "$have" = "$want" ] || echo "$tool $want is declared, but PATH has ${have:-none}"
	done <<<"$pins"
}

mise_candidates() {
	local data=${MISE_DATA_DIR:-${XDG_DATA_HOME:-${HOME:-}/.local/share}/mise}
	[ -z "${MISE_INSTALL_PATH:-}" ] || echo "$MISE_INSTALL_PATH"
	command -v mise || true
	printf '%s\n' "${HOME:-}/.local/bin/mise" "${HOME:-}/.nix-profile/bin/mise"
	printf '%s\n' "$data"/bootstrap/mise-*
	printf '%s\n' /usr/local/bin/mise /usr/bin/mise /opt/homebrew/bin/mise
}

find_mise() {
	local candidate version
	while IFS= read -r candidate; do
		[ -f "$candidate" ] && [ -x "$candidate" ] || continue
		version=$(MISE_SAFE=1 MISE_OFFLINE=1 "$candidate" --version 2>/dev/null </dev/null | cut -d ' ' -f 1) || continue
		if [ -n "$version" ] && [ "$(printf '%s\n' "$minimum_mise" "$version" | sort -V | head -n 1)" = "$minimum_mise" ]; then
			echo "$candidate"
			return
		fi
		echo "with-tools: ignoring $candidate: mise ${version:-of unknown version} is older than $minimum_mise" >&2
	done < <(mise_candidates)
}

select_tools() {
	local before mise tool want directories
	local specs=()
	before=$(problems)
	[ -n "$before" ] || return 0
	mise=$(find_mise)
	if [ -n "$mise" ]; then
		while read -r tool want; do specs+=("$tool@$want"); done <<<"$pins"
		directories=$(MISE_SAFE=1 MISE_OFFLINE=1 "$mise" -C "$root" bin-paths "${specs[@]}" 2>/dev/null </dev/null | paste -sd : -) || directories=
		[ -z "$directories" ] || PATH="$directories:$PATH"
		hash -r
		while read -r tool want; do
			case $tool in node | nodejs | python | go | golang | rust | uv | pnpm | yarn | bun | deno) continue ;; esac
			if MISE_SAFE=1 MISE_OFFLINE=1 "$mise" -C "$root" where "$tool@$want" >/dev/null 2>&1 </dev/null; then from_mise="$from_mise$tool "; fi
		done <<<"$pins"
		[ -n "$(problems)" ] || return 0
	fi
	{
		sed 's/^/with-tools: /' <<<"$before"
		if [ -n "$mise" ]; then
			echo "with-tools: $mise does not have every declared version installed"
		else
			echo "with-tools: no mise $minimum_mise or newer was found"
		fi
		echo "with-tools: run $root/scripts/setup.sh, or put the declared versions first on PATH"
	} >&2
	return 1
}

case ${1:-} in
-h | --help)
	usage
	exit 0
	;;
--print-path | --check | --list) ;;
'' | -*)
	usage >&2
	exit 2
	;;
esac
pins=$(declared)
case $1 in
--print-path)
	select_tools
	echo "$PATH"
	;;
--check)
	select_tools
	echo "$pins"
	;;
--list) cut -d ' ' -f 1 <<<"$pins" ;;
*)
	select_tools
	export PATH
	exec "$@"
	;;
esac
