#!/usr/bin/env bash
# Run a command with HOME and every XDG_* dir pointed at a fresh temp dir, removed on exit.
# Fails when the command left anything in the HOME root, see .agents/notes/implemented/architecture/2026-12-31-xdg-paths.md
# Usage: scripts/ci/home-guard.sh <command> [args...]
set -euo pipefail
# the uv package cache stays where it was, it is a tool cache outside the HOME being checked
export UV_CACHE_DIR="${UV_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/uv}"
root=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/home-guard.XXXXXX")
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/home" "$root/config" "$root/data" "$root/state" "$root/cache" "$root/runtime"
chmod 700 "$root/runtime"
export HOME="$root/home" XDG_CONFIG_HOME="$root/config" XDG_DATA_HOME="$root/data" \
    XDG_STATE_HOME="$root/state" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
status=0
"$@" || status=$?
left=$(ls -A "$HOME")
if [ -n "$left" ]; then
    echo "home-guard: the run left entries in the HOME root, write under XDG dirs instead:" >&2
    printf '  %s\n' $left >&2
    [ "$status" -ne 0 ] || status=1
fi
exit "$status"
