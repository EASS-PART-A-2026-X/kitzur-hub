#!/usr/bin/env bash
# Run the evals from anywhere: offline replay by default (no key, no network). See evals/README.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec uv run --project backend python -m evals "$@"
