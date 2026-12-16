#!/usr/bin/env bash
# Use only a separately built paired web host. Desktop stays local.
set -euo pipefail
source_dir="${1:?Supply the absolute patched source worktree path}"
bin="$source_dir/apps/server/dist/bin.mjs"
export T3CODE_HOME="$HOME/.508-code-paired"
export CODE508_PAIRED_HOST=1 DO_NOT_TRACK=1 T3CODE_TELEMETRY_ENABLED=false T3CODE_OTEL_SDK_DISABLED=true
policy="$(node "$bin" policy show)"
[[ "$policy" == *'508 Code embedded policy'* && "$policy" == *'"remote"'* && "$policy" == *'"connect": false'* && "$policy" == *'"telemetry": false'* ]] || { echo "Build the 508 paired host first." >&2; exit 1; }
exec node "$bin" serve --host 127.0.0.1 --port 35080 --no-browser
