#!/usr/bin/env bash
set -euo pipefail

# Deploy Flow Map app to a Cribl Cloud instance.
# Usage: ./scripts/deploy.sh [--version X.Y.Z]
#
# Reads CRIBL_CLOUD_URL and CRIBL_API_TOKEN from .env.test

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Load env
if [[ -f "$PROJECT_ROOT/.env.test" ]]; then
  set -a
  source "$PROJECT_ROOT/.env.test"
  set +a
fi

CRIBL_CLOUD_URL="${CRIBL_CLOUD_URL:?Set CRIBL_CLOUD_URL in .env.test}"
CRIBL_API_TOKEN="${CRIBL_API_TOKEN:?Set CRIBL_API_TOKEN in .env.test}"
API_BASE="${CRIBL_CLOUD_URL%/}/api/v1"

APP_ID="flow-map-test"
VERSION_FLAG="${1:-}"

echo "==> Building..."
(cd "$PROJECT_ROOT" && npm run build)

echo "==> Packaging..."
if [[ -n "$VERSION_FLAG" ]]; then
  (cd "$PROJECT_ROOT" && npm run package -- "$VERSION_FLAG")
else
  (cd "$PROJECT_ROOT" && npm run package -- --version 0.0.0-dev)
fi

# Find the .tgz
TGZ=$(find "$PROJECT_ROOT/build" -name '*.tgz' -type f | head -1)
if [[ -z "$TGZ" ]]; then
  echo "ERROR: No .tgz found in build/" >&2
  exit 1
fi
echo "==> Deploying $TGZ"

# Upload via Cribl REST API
HTTP_CODE=$(curl -s -o /dev/null -w '%{http_code}' \
  -X PUT \
  -H "Authorization: Bearer $CRIBL_API_TOKEN" \
  -F "file=@$TGZ" \
  "$API_BASE/a/$APP_ID")

if [[ "$HTTP_CODE" =~ ^2 ]]; then
  echo "==> Deployed successfully (HTTP $HTTP_CODE)"
else
  echo "ERROR: Deploy failed (HTTP $HTTP_CODE)" >&2
  curl -s -H "Authorization: Bearer $CRIBL_API_TOKEN" "$API_BASE/system/apps" | head -200
  exit 1
fi

echo "==> Verifying installation..."
INSTALLED=$(curl -s -H "Authorization: Bearer $CRIBL_API_TOKEN" \
  "$API_BASE/system/apps" | grep -o "\"$APP_ID\"" || true)

if [[ -n "$INSTALLED" ]]; then
  echo "==> App '$APP_ID' is installed and visible"
else
  echo "WARN: App not found in /system/apps — may need manual install"
fi

echo "==> Done. App URL: ${CRIBL_CLOUD_URL%/}/app-ui/$APP_ID"
