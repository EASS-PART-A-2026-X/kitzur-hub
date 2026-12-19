#!/usr/bin/env bash
# List every file that mentions a contract field, limit or name, grouped by area, before you change it.
#
# Covers what a contract change usually breaks besides its own code: test fixtures, recorded eval
# replies, seed data, e2e specs and generated API types.
#
# Usage:
#   scripts/impact.sh <name> [<name> ...]
#
# Example:
#   scripts/impact.sh SUMMARY_WHAT_MAX lecturer_notes
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Area label and the paths it covers, in the order a change usually flows.
AREAS=(
  "contracts|contracts/kitzur_contracts contracts/tests"
  "ai-service|ai-service/app ai-service/tests"
  "backend|backend/app backend/migrations backend/tests"
  "frontend|frontend/src frontend/tests frontend/openapi.json"
  "e2e|frontend/e2e"
  "evals|evals"
  "docs|docs README.md"
)

if (($# == 0)) || [[ "$1" == "-h" || "$1" == "--help" ]]; then
  sed -n '2,11p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit $(($# == 0 ? 2 : 0))
fi

cd "$ROOT"
for name in "$@"; do
  printf '== %s\n' "$name"
  found=0
  for area in "${AREAS[@]}"; do
    label="${area%%|*}"
    read -r -a paths <<<"${area#*|}"
    # -c gives per-file hit counts; generated caches and dependencies are skipped.
    hits="$(grep -rIc --exclude-dir={node_modules,.venv,__pycache__,dist,playwright-report,test-results} \
      -F -- "$name" "${paths[@]}" 2>/dev/null | grep -v ':0$' || true)"
    if [[ -n "$hits" ]]; then
      found=1
      printf '  %s\n' "$label"
      printf '%s\n' "$hits" | sed 's/^/    /'
    fi
  done
  ((found)) || printf '  no matches\n'
done
