#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
case "$(uname -sm)" in
  "Linux x86_64") platform=linux; arch=x64; target=AppImage ;;
  "Darwin arm64") platform=mac; arch=arm64; target=dmg ;;
  *) echo "Requires Linux x64 or macOS arm64" >&2; exit 1 ;;
esac
cd "$here"
export DO_NOT_TRACK=1 T3CODE_TELEMETRY_ENABLED=false T3CODE_OTEL_SDK_DISABLED=true
export T3CODE_DESKTOP_SIGNED=false CSC_IDENTITY_AUTO_DISCOVERY=false
[[ "$(pnpm --version)" == 12.26.0 ]] || { echo "Use pnpm 12.26.0" >&2; exit 1; }
pnpm --filter '@t3tools/desktop...' --filter 't3...' --filter '@t3tools/web...' \
  --filter './scripts...' --filter '@t3tools/monorepo' install --frozen-lockfile --ignore-scripts
export PATH="$PWD/node_modules/.bin:$PATH"
node scripts/build-desktop-artifact.ts --platform "$platform" --arch "$arch" --target "$target" \
  --build-version 0.1.16 --output-dir "$here/release"
node scripts/verify-508.mjs
