#!/usr/bin/env bash
# Fast bootstrap for a new git worktree:
#   - Enables git hooks (`core.hooksPath scripts/hooks`)
#   - Clones `frontend/node_modules` copy-on-write from another worktree whose
#     `frontend/package-lock.json` matches byte-for-byte (falls back to `npm ci`)
#   - Runs locked offline-first `uv sync` for missing Python venvs (never clones
#     `.venv`, because shebangs and editable `kitzur-contracts` paths are absolute)
#
# Usage:
#   scripts/worktree_setup.sh [--skip-frontend] [--skip-python] [--dry-run] [-h|--help]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKIP_FRONTEND=0
SKIP_PYTHON=0
DRY_RUN=0

usage() {
  sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while (($#)); do
  case "$1" in
    --skip-frontend)
      SKIP_FRONTEND=1
      shift
      ;;
    --skip-python)
      SKIP_PYTHON=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

canonical_path() {
  (cd "$1" 2>/dev/null && pwd -P) || printf '%s\n' "$1"
}

find_frontend_donor() {
  local root_real candidate candidate_real
  local lock="$ROOT/frontend/package-lock.json"
  [[ -f "$lock" ]] || return 1
  root_real="$(canonical_path "$ROOT")"

  local candidates=()
  if [[ -n "${ORCA_ROOT_PATH:-}" ]]; then
    candidates+=("$ORCA_ROOT_PATH")
  fi
  local line
  while IFS= read -r line; do
    case "$line" in
      "worktree "*)
        candidates+=("${line#worktree }")
        ;;
    esac
  done < <(git -C "$ROOT" worktree list --porcelain 2>/dev/null || true)

  for candidate in "${candidates[@]}"; do
    [[ -d "$candidate/frontend/node_modules" && -f "$candidate/frontend/package-lock.json" ]] || continue
    candidate_real="$(canonical_path "$candidate")"
    [[ "$candidate_real" == "$root_real" ]] && continue
    if cmp -s "$candidate/frontend/package-lock.json" "$lock"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

setup_frontend() {
  local target="$ROOT/frontend/node_modules"
  if [[ -d "$target" ]]; then
    printf 'frontend: node_modules already present\n'
    return 0
  fi

  local donor=""
  if donor="$(find_frontend_donor)"; then
    if ((DRY_RUN)); then
      printf 'frontend: dry-run would clone node_modules from %s\n' "$donor"
      return 0
    fi
    local tmp="$ROOT/frontend/.node_modules.tmp.$$"
    rm -rf "$tmp"
    local os_name
    os_name="$(uname -s)"
    if [[ "$os_name" == "Darwin" ]]; then
      if ! cp -cR "$donor/frontend/node_modules" "$tmp" 2>/dev/null; then
        rm -rf "$tmp"
        cp -a "$donor/frontend/node_modules" "$tmp"
      fi
    else
      cp --reflink=auto -a "$donor/frontend/node_modules" "$tmp"
    fi
    if ! mv "$tmp" "$target"; then
      rm -rf "$tmp"
      return 1
    fi
    printf 'frontend: cloned node_modules from %s\n' "$donor"
    return 0
  fi

  if ((DRY_RUN)); then
    printf 'frontend: dry-run would fallback to npm ci (no matching donor)\n'
    return 0
  fi
  printf 'frontend: no matching donor, running npm ci\n'
  (cd "$ROOT/frontend" && npm ci --prefer-offline --no-audit --no-fund)
}

setup_python_service() {
  local svc="$1"
  if [[ -d "$ROOT/$svc/.venv" ]]; then
    printf '%s: .venv already present\n' "$svc"
    return 0
  fi
  if ((DRY_RUN)); then
    printf '%s: dry-run would sync .venv with uv\n' "$svc"
    return 0
  fi
  (
    cd "$ROOT/$svc"
    uv sync --locked --offline --quiet || uv sync --locked --quiet
  )
  printf '%s: synced .venv\n' "$svc"
}

if ((DRY_RUN)); then
  printf 'hooks: dry-run would set core.hooksPath=scripts/hooks\n'
else
  git -C "$ROOT" config core.hooksPath scripts/hooks
  printf 'hooks: core.hooksPath=scripts/hooks\n'
fi

pids=()
names=()
summary_parts=()

if ((SKIP_FRONTEND)); then
  summary_parts+=("frontend=skipped")
else
  summary_parts+=("frontend")
  setup_frontend &
  pids+=($!)
  names+=("frontend")
fi

if ((SKIP_PYTHON)) || [[ -n "${UV_PROJECT_ENVIRONMENT:-}" ]]; then
  if [[ -n "${UV_PROJECT_ENVIRONMENT:-}" ]]; then
    summary_parts+=("python=external")
  else
    summary_parts+=("python=skipped")
  fi
else
  for svc in backend ai-service contracts; do
    summary_parts+=("$svc")
    setup_python_service "$svc" &
    pids+=($!)
    names+=("$svc")
  done
fi

failed=0
for i in "${!pids[@]}"; do
  if ! wait "${pids[$i]}"; then
    printf 'worktree-setup: FAILED %s\n' "${names[$i]}" >&2
    failed=1
  fi
done

if ((failed)); then
  exit 1
fi

joined=""
for part in "${summary_parts[@]}"; do
  if [[ -z "$joined" ]]; then
    joined="$part"
  else
    joined="${joined}, ${part}"
  fi
done
mode="ready"
((DRY_RUN)) && mode="dry-run"
printf 'worktree-setup: %s (%s)\n' "$mode" "$joined"
