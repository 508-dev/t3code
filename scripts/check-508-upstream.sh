#!/usr/bin/env bash
# Compare committed revisions without checking out or running upstream code.
set -euo pipefail
cd "$(dirname "$0")/.."
target=$(git rev-parse --verify --end-of-options "${1:?Pass an upstream commit or tag}^{commit}")
base=$(git merge-base HEAD "$target")
echo "Checking $(git rev-parse --short HEAD) against $target from $base"
status=0
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
GIT_ALTERNATE_OBJECT_DIRECTORIES=$(git rev-parse --path-format=absolute --git-path objects)
export GIT_ALTERNATE_OBJECT_DIRECTORIES
export GIT_OBJECT_DIRECTORY="$scratch"
git merge-tree --write-tree --name-only HEAD "$target" || status=1
git diff --no-ext-diff --no-textconv -U0 "$base" "$target" -- apps/{desktop,web,server}/src packages/{shared,client-runtime}/src > "$scratch/changes"
if awk '/^diff --git / {file=$4}
  /^\+[^+]/ && tolower($0) ~ /(posthog|sentry|opentelemetry|otlp|telemetry|sendbeacon|analytics[.](track|identify))/ {
    if (!seen[file]++) print "Review reporting change in " file
    found=1
  }
  END {exit !found}' "$scratch/changes"; then
  status=1
fi
git diff --name-only "$base" "$target" -- apps/desktop/src/boot.ts packages/shared/src/managedPolicyFile.ts scripts/build-desktop-artifact.ts > "$scratch/critical"
if [[ -s "$scratch/critical" ]]; then
  echo "Review changes to desktop startup, packaging or policy"
  cat "$scratch/critical"
  status=1
fi
exit "$status"
