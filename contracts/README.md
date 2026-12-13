# kitzur-contracts

What crosses the backend to AI service boundary, defined once: enums (`SpeakerRole`,
`FailureCode`, `AnswerMode`), size limits, quote normalization and the NDJSON stream models.
Both services install it as a `uv` path dependency.

```bash
uv sync
uv run pytest
uv run ruff check . && uv run ruff format --check .
```
