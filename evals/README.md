# Evals (`evals/`)

Scores the four AI features through the real backend pipelines (`ask_lecture`, `extract_template`,
`generate_mock_exam`, `analyze_lecture`). Each case gets a fresh, migrated SQLite database with the
course's committed lectures, past exams and template, so a case never depends on another.

| Suite | Measures |
|---|---|
| `ask` | support accuracy, citation validity (quotes re-checked against the stored segment), clean refusals, retrieval hit rate, Hebrew output |
| `template` | question count, points and cap, choose k, shared stimuli, answer types, solver kinds, against a golden template |
| `mock_exam` | completion, structure, solver keys solved again from the saved stimulus by the evals' own code (`exam_keys.py`), grounding, wording not copied from a past exam (`originality.py`), Hebrew stems |
| `radar` | planted exam hints found (each hit pairs with one hint; one segment away counts, for student Q&A), decoys such as idioms and logistics ignored, quotes re-checked against the stored segment, Hebrew topic and reason |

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
and body.

A call to an endpoint with no unused recorded reply, or a recorded reply left unused, fails the
case: record again. A call whose request body changed (a new prompt, other excerpts) does not
fail: it gets the next recorded reply of its endpoint, and the report counts it under "Replay
drift", in total and per recording (`--json` lists every recording). Scores of drifted calls judge
replies to the old request, so record again before trusting them; that needs a paid live run.
The committed recordings already drift: EASS embeddings, some calls of `ask`, `mock_exam` and every `radar` case.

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
for the 7-model comparison that led to this choice. Offline replay scores those
recorded replies again with no API key and no network calls.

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

## Recorded results (2026-12-16)

Retrieval used `baai/bge-m3` embeddings and `typesafe/jev-1.14` reranking. All four suites (`ask`, `template`, `mock_exam` and `radar`) were recorded live on a single model, `meta/muse-ember-1.1`, chosen after the 7-model OpenRouter benchmark in [docs/benchmarks/2026-12-16-openrouter-model-eval.md](../docs/benchmarks/2026-12-16-openrouter-model-eval.md) (replacing the earlier `z-ai/glm-5.3-flash` + `deepseek/deepseek-v4.1-flash-1214` split: faster across every suite, lower cost and zero foreign-script leaks). Offline replay gives the scores below in about 1 s. The `mock_exam` key and copy checks and the radar pairing became stricter on 2026-12-24; replaying the same recordings gave the same scores.

| Suite | Model | Cases | Metric | Score | Threshold | Result | Live elapsed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ask` | `meta/muse-ember-1.1` | 16 | `support_accuracy` | 1.00 | 0.80 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 10 | `citation_validity` | 1.00 | 0.90 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 6 | `refusal_cleanliness` | 1.00 | 1.00 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 10 | `retrieval_hit_rate` | 1.00 | 0.80 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 16 | `hebrew_rate` | 1.00 | 0.90 | pass | 69.6 s |
| `template` | `meta/muse-ember-1.1` | 2 | `question_count_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `points_and_cap_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `choose_k_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `shared_stimulus_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `answer_type_accuracy` | 1.00 | 0.90 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `solver_kind_recall` | 1.00 | 0.80 | pass | 9.9 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `completion_rate` | 1.00 | 0.75 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `structure_match` | 1.00 | 1.00 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `solver_verified_rate` | 1.00 | 0.80 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `grounding_rate` | 1.00 | 0.90 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `no_copy_pass_rate` | 1.00 | 1.00 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `hebrew_rate` | 1.00 | 0.90 | pass | 55.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `hint_recall` | 1.00 | 0.80 | pass | 58.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `hint_precision` | 0.95 | 0.80 | pass | 58.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `quote_validity` | 1.00 | 1.00 | pass | 58.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `hebrew_rate` | 1.00 | 0.90 | pass | 58.5 s |
