# kitzur-contracts

What crosses the backend to AI service boundary, defined once: enums (`SpeakerRole`,
`FailureCode`, `AnswerMode`, `ExamTerm`), size limits, quote normalization, question/stimulus
models (`questions.py`, `stimuli.py`, `final_keys.py`), exam templates (`templates.py`,
`template_stream.py`), mock exam solver inputs and drafts (`solver_inputs.py`, `mock_exams.py`,
`exam_stream.py`), lecture analysis (`lecture_analysis.py`, `lecture_summary.py`, `lecture_stream.py`,
`card_quality.py`), search calls (`search.py`), the AI mode (`ai_mode.py`), and NDJSON stream events
(`ai_stream.py`).
Both services install it as a `uv` path dependency.

```bash
uv sync
uv run pytest
uv run ruff check . && uv run ruff format --check .
```
