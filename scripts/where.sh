#!/usr/bin/env bash
# Find where a name lives in the code, in a few short lines instead of a raw grep dump.
#
# Searches tracked source files only: whatever .ignore lists (generated API files, lockfiles,
# eval recordings, seed transcripts, media, old plans) is left out, and every hit line is cut
# short, so one match in a 14 KB JSON line cannot flood the screen (or an agent's context).
# Definitions come first.
#
# Usage:
#   scripts/where.sh <name> [<name> ...]        whole-word match, case-sensitive
#   WHERE_MAX=80 scripts/where.sh <name>        show more hits (default 40 per name)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MAX="${WHERE_MAX:-40}"
# Long enough for a signature, short enough that 40 hits stay one screen.
LINE_CHARS=160
# A line that defines the name (Python, TypeScript or a module constant) rather than uses it.
KEYWORD='(export[[:space:]]+)?(default[[:space:]]+)?(async[[:space:]]+)?(def|class|function|const|let|type|interface|enum)'
# Skip what code search skips: the patterns in .ignore (one list for ripgrep, the agent's Grep
# tool and this script), as git "exclude" pathspecs. A folder pattern ("evals/recordings/")
# covers everything under it.
NOISE=()
while IFS= read -r pattern; do
  [[ -z "$pattern" || "$pattern" == \#* ]] && continue
  [[ "$pattern" == */ ]] && pattern="${pattern}**"
  NOISE+=(":(exclude,glob)${pattern}")
done <"$ROOT/.ignore"

if (($# == 0)) || [[ "$1" == "-h" || "$1" == "--help" ]]; then
  sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit $(($# == 0 ? 2 : 0))
fi

cd "$ROOT"
# awk cuts the list itself: "head" would close the pipe early, and pipefail would then end the
# whole run before the next name.
for name in "$@"; do
  hits="$(git grep -n -I -w -F -e "$name" -- . "${NOISE[@]}" | cut -c "1-$LINE_CHARS" || true)"
  total="$(printf '%s' "$hits" | grep -c . || true)"
  files="$(printf '%s\n' "$hits" | { grep . || true; } | cut -d: -f1 | sort -u | wc -l | tr -d ' ')"
  printf '== %s: %s hits in %s files\n' "$name" "$total" "$files"
  ((total)) || continue
  defines="^[^:]+:[0-9]+:[[:space:]]*(${KEYWORD}[[:space:]]+${name}([^A-Za-z0-9_]|$)|${name}[[:space:]]*(:[^=]*)?=)"
  {
    printf '%s\n' "$hits" | grep -E "$defines" || true
    printf '%s\n' "$hits" | grep -vE "$defines" || true
  } | awk -v max="$MAX" '!seen[$0]++ && ++shown <= max'
  if ((total > MAX)); then
    printf '  ... %s more (WHERE_MAX=%s to see them)\n' "$((total - MAX))" "$total"
  fi
done
