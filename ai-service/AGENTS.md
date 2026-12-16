# AI service rules (`ai-service/`)

Applies when editing `ai-service/`. Root rules and Code standards in `../AGENTS.md` still apply.

## Rules
1. Tests run offline only (`AI_MODEL=test`, never call a paid API or the network). Run verification
   stacks with `AI_MODEL=test` unless the owner explicitly asks for the real model.
2. Prompts, retry reasons and canned answers live in the prompts module, never inline in agent or
   endpoint code.
3. Shared enums, limits, quote helpers and stream schemas come from `contracts/` (`kitzur_contracts`),
   never copied by hand.
4. Read environment variables through the single settings class in `app/settings.py`.

## Commands (from `ai-service/`)
```bash
uv sync                      # install
uv run fastapi dev --port 8001
uv run pytest                # offline tests only
uv run ruff check . && uv run ruff format --check .
```
In a Linux VM against a macOS checkout, keep the venv out of the repo
(`export UV_PROJECT_ENVIRONMENT=$HOME/.venvs/kitzur-hub-ai`).
