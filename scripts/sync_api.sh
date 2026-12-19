#!/usr/bin/env bash
# Regenerate OpenAPI JSON and frontend API types/constants, then stage all three files.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

(cd "$ROOT/backend" && uv run python -m scripts.export_openapi)
(cd "$ROOT/frontend" && npm run gen:api)
git -C "$ROOT" add frontend/openapi.json frontend/src/api/schema.d.ts frontend/src/api/generated.ts

printf 'sync-api: exported openapi.json, regenerated frontend API files, and staged all three.\n'
