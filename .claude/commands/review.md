---
description: Review the current branch against the project rules
---
Review `git diff main...HEAD` (only the diff, not the whole repo). Read the folder `AGENTS.md` only for services touched in the diff. Check, and list findings with file:line:

1. Bugs and missed error states (loading, empty, error, lost reply).
2. Hard rules and Code standards in `AGENTS.md` and touched service `AGENTS.md`: docstrings/JSDoc, no em dashes, no hard-coded UI text, no `any`, no AI attribution.
3. Layering: HTTP only in `frontend/src/api`, data access only in hooks, only the backend touches the database.
4. Tests: does each new guard have a test that fails without it?
5. Dead code, unused exports, magic values that belong in `config/constants.ts`.
6. Every changed comment that states a number, order or comparison: recompute it from the code in the diff.
   Every changed doc sentence: does the code still do that (names are checked by `check_doc_refs.py`,
   prose is not)?
7. Every CSS, class or state change: name the visible state it affects and point to the
   `e2e/ui-states.spec.ts` test or browser check that covers it.
8. List every new suppression (`python3 scripts/check_suppressions.py`) and every literal passed to a
   union-typed parameter, for the owner.
9. Any place the diff or its summary relaxes or reinterprets a standard: flag it for the owner (hard rule 10).

Fix what is clearly wrong; ask before anything that changes behavior or a decision.
