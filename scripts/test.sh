#!/usr/bin/env bash
# Run the tests in the given files or folders with the right runner, quietly: one line per
# service on pass, a trimmed failure report on fail.
#
# Each path is routed to its project (backend, ai-service, contracts: pytest; scripts/tests and
# evals/tests: pytest on the backend's environment; frontend/tests: Vitest; frontend/e2e:
# Playwright), so an agent never has to pick a folder, a runner or its flags, and never pays for
# a full log to learn that everything passed. This is the iteration loop; "done" is still
# scripts/check_all.sh (AGENTS.md hard rule 11).
#
# Usage:
#   scripts/test.sh backend/tests/test_queue.py frontend/tests/ask-lecture.test.tsx
#   scripts/test.sh backend/tests/test_queue.py -- -k lease    (arguments after -- go to every runner)
#   VERBOSE=1 scripts/test.sh ...                               (stream the runners' full output)
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FAILED=0
PATHS=()
EXTRA=()

if (($# == 0)) || [[ "$1" == "-h" || "$1" == "--help" ]]; then
  sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit $(($# == 0 ? 2 : 0))
fi
while (($#)); do
  if [[ "$1" == "--" ]]; then
    shift
    EXTRA=("$@")
    break
  fi
  PATHS+=("$1")
  shift
done

project_of() {
  # Print "<runner> <folder to run in> <path relative to that folder>" for one repository path.
  local rel="${1#./}"
  rel="${rel#"$ROOT"/}"
  case "$rel" in
    backend/* | ai-service/* | contracts/*) printf 'pytest %s %s\n' "${rel%%/*}" "${rel#*/}" ;;
    scripts/* | evals/*) printf 'pytest backend ../%s\n' "$rel" ;;
    frontend/e2e/* | frontend/e2e) printf 'playwright frontend %s\n' "${rel#frontend/}" ;;
    frontend/*) printf 'vitest frontend %s\n' "${rel#frontend/}" ;;
    *) printf 'unknown . %s\n' "$rel" ;;
  esac
}

run_group() {
  # Run one runner in one folder on its paths; print one PASS line or a trimmed failure log.
  local runner="$1" dir="$2"
  shift 2
  local cmd=()
  case "$runner" in
    # -c: scripts/ and evals/ tests sit outside backend/, where pytest would not find its config
    # and would drop the network ban and the timeout.
    pytest) cmd=(uv run --quiet pytest -c pyproject.toml -q --tb=short -p no:cacheprovider "$@") ;;
    vitest) cmd=(npx vitest run "$@") ;;
    playwright) cmd=(env AI_MODEL=test npx playwright test --reporter=line "$@") ;;
  esac
  ((${#EXTRA[@]})) && cmd+=("${EXTRA[@]}")
  if [[ -n "${VERBOSE:-}" ]]; then
    (cd "$ROOT/$dir" && "${cmd[@]}") || FAILED=1
    return
  fi
  local log started
  log="$(mktemp)"
  started=$SECONDS
  if (cd "$ROOT/$dir" && "${cmd[@]}") >"$log" 2>&1; then
    printf 'PASS  %s %s: %s (%ds)\n' "$dir" "$runner" "$(summary "$log")" "$((SECONDS - started))"
  else
    printf 'FAIL  %s %s (%ds)\n' "$dir" "$runner" "$((SECONDS - started))"
    python3 "$ROOT/scripts/trim_log.py" "$log" || cat "$log"
    FAILED=1
  fi
  rm -f "$log"
}

summary() {
  # The runner's own count line ("12 passed in 0.4s", "Tests  3 passed (3)"), color codes removed.
  sed 's/\x1b\[[0-9;]*m//g' "$1" | grep -E '[0-9]+ passed' | tail -n 1 | sed 's/^[ =]*//; s/[ =]*$//'
}

# Pytest cuts summary lines to 80 columns off a terminal, which drops the error message.
export COLUMNS="${COLUMNS:-200}"
GROUPS_FILE="$(mktemp)"
for path in "${PATHS[@]}"; do
  read -r runner dir rel <<<"$(project_of "$path")"
  if [[ "$runner" == unknown ]]; then
    printf 'SKIP  %s: not under a test project (backend, ai-service, contracts, frontend, scripts, evals)\n' "$rel"
    FAILED=1
    continue
  fi
  printf '%s %s %s\n' "$runner" "$dir" "$rel" >>"$GROUPS_FILE"
done
# One run per runner and folder, in a stable order, with all of its paths.
while read -r runner dir; do
  # A read loop, not mapfile: macOS ships bash 3.2, which has no mapfile.
  rels=()
  while read -r rel; do rels+=("$rel"); done < <(awk -v r="$runner" -v d="$dir" '$1 == r && $2 == d { print $3 }' "$GROUPS_FILE")
  run_group "$runner" "$dir" "${rels[@]}" </dev/null
done < <(awk '{ print $1, $2 }' "$GROUPS_FILE" | sort -u)
rm -f "$GROUPS_FILE"
exit "$FAILED"
