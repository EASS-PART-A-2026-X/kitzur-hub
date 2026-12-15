#!/usr/bin/env bash
# The one entry point for every check. CI runs each section in its own job; agents and people run
# the same script, so "done" always means "the CI commands passed", never a hand-picked subset.
#
#   scripts/check_all.sh              every section (what /finish-stage requires)
#   scripts/check_all.sh fast         lint, types and repo scripts only (the Stop hook)
#   scripts/check_all.sh backend      one section: backend | ai-service | contracts | frontend | repo | e2e
#
# Exit code is non-zero when any step fails; every step still runs so one run shows all failures.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FAILED=()

step() {
  # Run one named command from a folder and record a failure without stopping.
  local dir="$1" name="$2"
  shift 2
  printf '\n== %s: %s\n' "$dir" "$name"
  if ! (cd "$ROOT/$dir" && "$@"); then
    FAILED+=("$dir: $name")
  fi
}

python_lint() {
  # Ruff lint and format for one Python project.
  step "$1" "ruff check" uv run ruff check .
  step "$1" "ruff format" uv run ruff format --check .
}

python_service() {
  # A Python project: locked install, tests, lint.
  step "$1" "uv sync" uv sync --locked
  [[ "$MODE" == fast ]] || step "$1" "pytest" uv run pytest
  python_lint "$1"
}

backend() {
  python_service backend
  [[ "$MODE" == fast ]] || step backend "openapi.json matches the code" \
    bash -c 'uv run python -m scripts.export_openapi && git diff --exit-code ../frontend/openapi.json'
}

frontend() {
  [[ -n "${CI:-}" ]] && step frontend "npm ci" npm ci
  step frontend "lint (biome check)" npm run lint
  step frontend "typecheck (tsc -b)" npm run typecheck
  [[ "$MODE" == fast ]] && return
  step frontend "unit tests" npm test
  step frontend "build" npm run build
  step frontend "generated API types match openapi.json" \
    bash -c 'npm run gen:api && git diff --exit-code src/api/schema.d.ts src/api/generated.ts'
}

repo() {
  # Repo-wide rules that no single service owns. Runs on the backend's locked Python, Ruff and
  # pytest, so CI's system python3 version never matters.
  local py=(uv run --project backend python)
  step . "no em dash" "${py[@]}" scripts/check_no_em_dash.py
  step . "file length" "${py[@]}" scripts/check_file_length.py
  step . "python standards (messages, typed dicts)" "${py[@]}" scripts/check_python_standards.py
  step . "suppressions have reasons and fit the budget" "${py[@]}" scripts/check_suppressions.py
  step . "docs name code that exists" "${py[@]}" scripts/check_doc_refs.py
  step backend "ruff on scripts/ and hooks" uv run ruff check ../scripts ../.claude/hooks
  step backend "ruff format on scripts/ and hooks" uv run ruff format --check ../scripts ../.claude/hooks
  step backend "tests of scripts/" uv run pytest ../scripts/tests -p no:cacheprovider -W error
  step backend "ruff on evals/" uv run ruff check ../evals
  step backend "ruff format on evals/" uv run ruff format --check ../evals
  [[ "$MODE" == fast ]] && return
  step backend "tests of evals/" uv run pytest ../evals/tests -p no:cacheprovider -W error
  # Offline replay of the recorded model outputs: no key, no network (hard rule 6).
  step . "offline evals meet their thresholds" "${py[@]}" -m evals --mode offline
}

e2e() {
  # Real browser against a fresh backend; AI_MODEL=test so no paid model is called (hard rule 6).
  step frontend "e2e (playwright)" env AI_MODEL=test npm run e2e
}

MODE="${1:-all}"
case "$MODE" in
  all) backend; python_service ai-service; python_service contracts; frontend; repo ;;
  fast) python_service backend; python_service ai-service; python_service contracts; frontend; repo ;;
  backend) backend ;;
  ai-service | contracts) python_service "$MODE" ;;
  frontend) frontend ;;
  repo) repo ;;
  e2e) e2e ;;
  *) echo "unknown section: $MODE" >&2; exit 2 ;;
esac

if ((${#FAILED[@]})); then
  printf '\nFAILED (%d):\n' "${#FAILED[@]}"
  printf '  - %s\n' "${FAILED[@]}"
  exit 1
fi
[[ "$MODE" == all ]] && printf '\nAll checks passed.\n' || printf '\nAll %s checks passed.\n' "$MODE"
