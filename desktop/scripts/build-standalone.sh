#!/usr/bin/env bash
# electron-builder cannot package npm-workspace symlinks (@replayable/cli, @replayable/runner
# resolve outside desktop/). Build from a standalone copy: pack the two workspace packages
# into tarballs, install them as real dependencies in a temp dir, run electron-builder there,
# and copy the installers back to desktop/release.
#
#   desktop/scripts/build-standalone.sh [--mac|--win|--linux]   (default: this computer's own kind)
set -euo pipefail
case "$(uname -s)" in Darwin) OWN=--mac ;; Linux) OWN=--linux ;; *) OWN=--win ;; esac
TARGET="${1:-$OWN}"; shift || true   # further arguments go to electron-builder (e.g. --arm64 --x64)
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STAGE="$(mktemp -d /tmp/qa-desktop-build.XXXXXX)"
CACHE="${NPM_CACHE_DIR:-/tmp/npm-cache-qa}"
echo "staging in $STAGE"

cp -R "$ROOT/desktop/src" "$ROOT/desktop/build" "$ROOT/desktop/package.json" "$STAGE/"
mkdir -p "$STAGE/vendor"
( cd "$ROOT/runner" && npm pack --silent --pack-destination "$STAGE/vendor" >/dev/null )
( cd "$ROOT/cli" && npm pack --silent --pack-destination "$STAGE/vendor" >/dev/null )
RUNNER_TGZ="$(ls "$STAGE"/vendor/replayable-runner-*.tgz)"
CLI_TGZ="$(ls "$STAGE"/vendor/replayable-cli-*.tgz)"

# Point the workspace deps at the tarballs; the cli's own runner dep must resolve too.
node - "$STAGE/package.json" "$RUNNER_TGZ" "$CLI_TGZ" <<'EOF'
const fs = require('fs');
const [file, runner, cli] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
pkg.dependencies['@replayable/runner'] = `file:${runner}`;
pkg.dependencies['@replayable/cli'] = `file:${cli}`;
pkg.overrides = { '@replayable/runner': `file:${runner}` };
fs.writeFileSync(file, JSON.stringify(pkg, null, 2));
EOF

cd "$STAGE"
npm install --no-audit --no-fund --cache "$CACHE"
# Unsigned local build: no signing identity is used and nothing is published or uploaded.
npx electron-builder "$TARGET" "$@" --publish never
mkdir -p "$ROOT/desktop/release"
# An unpacked app folder of this build (mac, mac-arm64, win-unpacked…) REPLACES the one an
# earlier build left, so files that no longer exist do not stay inside it. Installers keep
# their versioned names, so older ones stay.
for built in "$STAGE"/release/*/; do
  [ -d "$built" ] && rm -rf "$ROOT/desktop/release/$(basename "$built")"
done
cp -R "$STAGE"/release/* "$ROOT/desktop/release/"
echo "installers copied to $ROOT/desktop/release:"
ls -la "$ROOT/desktop/release" | grep -Ei "dmg|zip|exe|AppImage" || true
