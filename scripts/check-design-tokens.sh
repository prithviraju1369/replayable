#!/usr/bin/env bash
# Fails when a UI source file introduces a raw colour literal outside the token files.
# Usage: scripts/check-design-tokens.sh [path...]   (default: all four UI trees)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PATHS=("$@")
if [ ${#PATHS[@]} -eq 0 ]; then
  PATHS=(
    "$ROOT/frontend/src"
    "$ROOT/desktop/src/renderer"
    "$ROOT/../browser-agent/browser-agent/ui"
    "$ROOT/../replayable-recorder/src/overlay"
    "$ROOT/../replayable-recorder/src/popup"
    "$ROOT/../replayable-recorder/src/content"
    "$ROOT/../replayable-recorder/src/inspector"
  )
fi
# Allowed: generated token files, the token source, tests, print stylesheet, and the
# inspector's exported HTML report (which must be self-contained).
EXCLUDE='(/design/tokens\.(css|js|ts):|/tokens\.css:|tokens\.json:|\.test\.|\.e2e\.)'
status=0
for p in "${PATHS[@]}"; do
  [ -e "$p" ] || continue
  while IFS= read -r line; do
    status=1
    echo "$line"
  done < <(grep -rnE --include='*.tsx' --include='*.ts' --include='*.jsx' --include='*.css' --include='*.html' \
      -e '#[0-9a-fA-F]{6}\b' -e '#[0-9a-fA-F]{3}\b' -e 'rgba?\(' "$p" 2>/dev/null \
      | grep -vE "$EXCLUDE" \
      | grep -vE 'qa-allow-literal' || true)
done
if [ $status -ne 0 ]; then
  echo
  echo "Raw colour literals found. Use --qa-* tokens (CSS) or tokens.js (inline styles)."
  echo "A line may carry the comment 'qa-allow-literal' when a literal is unavoidable (e.g. exported HTML)."
  exit 1
fi
echo "design tokens: no raw colour literals"
