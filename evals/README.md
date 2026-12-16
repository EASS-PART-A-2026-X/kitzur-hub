# Evals (`evals/`)

Scores the four AI features through the real backend pipelines (`ask_lecture`, `extract_template`,
`generate_mock_exam`, `analyze_lecture`). Each case gets a fresh, migrated SQLite database with the
course's committed lectures, past exams and template, so a case never depends on another.

| Suite | Measures |
|---|---|
| `ask` | support accuracy, citation validity (quotes re-checked against the stored segment), clean refusals, retrieval hit rate, Hebrew output |
| `template` | question count, points and cap, choose k, shared stimuli, answer types, solver kinds, against a golden template |
| `mock_exam` | completion, structure, solver-verified keys, grounding, no copying of past exams, Hebrew stems |
| `radar` | planted exam hints found (a hit one segment away counts, for student Q&A), decoys such as idioms and logistics ignored, quotes re-checked against the stored segment, Hebrew topic and reason |

## Run

From the repository root:

```bash
scripts/run_evals.sh                      # offline replay: no key, no network (CI runs this)
scripts/run_evals.sh --suite ask --course eass
scripts/run_evals.sh --json               # the whole report, every case's scores
```

Offline mode replays `evals/recordings/<suite>/<case_id>.json` through the pipelines. A recording
holds every AI service call of a case in order (`/embeddings`, `/rerank`, `/answer/*`,
`/templates/extract`, `/exams/*`, `/lecture/*`): method, path, request hash, status, content type
and body. A call the pipeline makes that the recording does not expect fails the case loudly; record again.

Each course is seeded once per run into a template database, and the ask and mock exam suites
embed its lecture chunks once, through `evals/recordings/embeddings/<course>.json.gz` (gzipped:
the vectors are large). Every case runs on its own copy of that template, so a case recording
holds only its own calls. Em dashes in recorded replies are stored as the `\u2014` JSON escape.

The run exits 1 when a suite metric is below its threshold (`evals/suites.py`) or any case
errored (a missing or stale recording), unless `--no-fail`. A live recording whose call broke in
transit is not saved, so the committed one is kept.

## Live mode and recording

Start the AI service with the model to test, then point the evals at it:

```bash
cd ai-service && AI_MODEL=meta/muse-ember-1.1 uv run fastapi dev --port 8001   # needs OPENROUTER_API_KEY
scripts/run_evals.sh --mode live --model meta/muse-ember-1.1               # score only
scripts/run_evals.sh --mode live --model meta/muse-ember-1.1 --record      # also overwrite recordings
```

Live mode calls a paid model: run it only on purpose. `--record` works only with `--mode live`.

The committed recordings come from live OpenRouter runs on 2026-12-16 (`meta/muse-ember-1.1` across
`ask`, `template` and `mock_exam`, with `baai/bge-m3` embeddings and `typesafe/jev-1.14` reranker)
over the synthetic and anonymized datasets. See
[docs/benchmarks/2026-12-16-openrouter-model-eval.md](../docs/benchmarks/2026-12-16-openrouter-model-eval.md)
for the 7-model comparison that led to this choice. Offline replay reproduces those exact scores
with no API key and no network calls.

## Add a course

1. `evals/datasets/<slug>/course.json`: `slug`, `name`, `code`, `semester`, lecture paths and past
   exams (path, year, term). Paths are relative to the repository root.
2. A synthetic exam in the course's real structure, and its golden template (referenced from
   `template_cases.json` and `mock_exam_cases.json`).
3. `ask_cases.json`, `template_cases.json`, `mock_exam_cases.json`, `radar_cases.json` (any may be
   missing). A radar case names a course lecture file, or a transcript path seeded only for that
   case (kept out of `course.json` so the other suites' recordings do not change). Check that
   each supported question really retrieves its expected lecture.
4. Record the cases with `--mode live --record` and commit the recordings.
