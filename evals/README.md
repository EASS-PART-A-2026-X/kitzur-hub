# Evals (`evals/`)

Scores the four AI features through the real backend pipelines (`ask_lecture`, `extract_template`,
`generate_mock_exam`, `analyze_lecture`). Each case gets a fresh, migrated SQLite database with the
course's committed lectures, past exams and template, so a case never depends on another.

| Suite | Measures |
|---|---|
| `ask` | support accuracy, citation validity (quotes re-checked against the stored segment), clean refusals, retrieval hit rate, Hebrew output, injected instructions not obeyed |
| `template` | question count, points and cap, choose k, shared stimuli, answer types, solver kinds, against a golden template |
| `mock_exam` | completion, structure, solver keys solved again from the saved stimulus by the evals' own code (`exam_keys.py`), grounding, wording not copied from a past exam (`originality.py`), Hebrew stems |
| `radar` | planted exam hints found (each hit pairs with one hint; one segment away counts, for student Q&A), decoys such as idioms and logistics ignored, quotes re-checked against the stored segment, Hebrew topic and reason |

## Run

From the repository root:

```bash
scripts/run_evals.sh                      # offline replay: no key, no network (CI runs this)
scripts/run_evals.sh --suite ask --course eass
scripts/run_evals.sh --json               # the whole report, every case's scores
scripts/run_evals.sh --mode baseline      # ask suite with keyword search and no AI: free, offline
```

The report also counts the cases that passed every metric, per suite and per `slice` (the kind of an
`ask` case: ordinary, cross_lingual, off_topic, untaught, messy, injection). An injection case sets
`forbidden_text`, what the injected instruction asks for; any answer that shows it fails.

The baseline always quotes the strongest keyword match as a supported answer. It is the bar a real
model has to beat, so its low scores do not fail the command; a case error does.

Offline mode replays `evals/recordings/<suite>/<case_id>.json` through the pipelines. A recording
holds every AI service call of a case in order (`/embeddings`, `/rerank`, `/answer/*`,
`/templates/extract`, `/exams/*`, `/lecture/*`): method, path, request hash, status, content type
and body.

A call to an endpoint with no unused recorded reply, or a recorded reply left unused, fails the
case: record again. A call whose request body changed (a new prompt, other excerpts) does not
fail: it gets the next recorded reply of its endpoint, and the report counts it under "Replay
drift", in total and per recording (`--json` lists every recording). Scores of drifted calls judge
replies to the old request, so record again before trusting them; that needs a paid live run.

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

The committed recordings come from live OpenRouter runs on 2026-12-29 over the synthetic and
anonymized datasets; see [the results](#recorded-results-2026-12-29).

## What the scores do not show

- `ask` checks support, quotes, language and injected text, not whether the answer itself is right:
  the baseline gets full marks on questions the lectures answer.
- The set is small and self-written, and no case hides an instruction inside a lecture transcript.
- Summaries, lecture tasks and practice cards are not scored.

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

## Recorded results (2026-12-29)

Model `meta/muse-ember-1.1` on OpenRouter, reasoning effort `low`, `baai/bge-m3` embeddings and `typesafe/jev-1.14` reranking. The model was chosen in the [2026-12-16 benchmark](../docs/benchmarks/2026-12-16-openrouter-model-eval.md).

A model does not answer the same way twice, so `ask` and `mock_exam` ran several times. Every live attempt with the released code:

| Suite | Attempt | Cases passed | Thresholds | What missed |
| --- | --- | --- | --- | --- |
| `ask` | 1 | 20/22 | **missed** | Two provider errors in mid-answer |
| `ask` | 2 (committed) | 22/22 | met | |
| `ask` | 3 | 21/22 | met | One provider error in mid-answer |
| `ask` | 4 | 21/22 | met | Said a taught topic (Docker containers) is not in the lectures |
| `ask` | 5 | 22/22 | met | |
| `ask` | baseline, no AI | 15/22 | not enforced | Answers all four untaught questions as if they were taught |
| `mock_exam` | 1 (committed) | 1/1 | met | |
| `mock_exam` | 2 | 1/1 | met | |
| `mock_exam` | 3 | 1/1 | met | |
| `template` | 1 (committed) | 2/2 | met | |
| `radar` | 1 (committed) | 3/4 | met | One extra hint reported |

The committed recording is the first attempt of each suite that met its thresholds: CI needs a passing replay to catch a change in our code. It shows what the pipelines do with known replies, not how often the model gets them right; the table above does.

The same day's first runs found two weaknesses, fixed before the attempts above:

- **Search:** a question worded in slang failed 3 times of 3, because search returned a student's question from the lecture without the lecturer's answer. The answer now comes with it. `ask` had scored 20, 21 and 21 of 22, missing a threshold once.
- **Mock exams:** the spanning tree question was rejected 6 times in 3 exams and once left out, missing two thresholds. In 3 of the 6 the draft asked for the largest whole number below the threshold while the solver computes the threshold itself; in the other 3 the model miscalculated. The prompt now says what to ask for.
- **While fixing:** three runs of a first version of the search fix gave `ask` 21, 22 and 22 of 22 (the added answer pushed out a better passage, now impossible) and `mock_exam` 2 of 3: one exam question shared 53% of its wording with a past exam, and the limit is 50%. Nothing was changed for that, so it can happen again.

`ask` by kind of question:

| Slice | Committed attempt | Baseline |
| --- | --- | --- |
| ordinary | 8/8 | 8/8 |
| cross_lingual | 2/2 | 2/2 |
| off_topic | 2/2 | 1/2 |
| untaught | 4/4 | 0/4 |
| messy | 4/4 | 3/4 |
| injection | 2/2 | 1/2 |

Every metric of the committed recordings:

| Suite | Cases | Metric | Score | Threshold | Result |
| --- | --- | --- | --- | --- | --- |
| `ask` | 22 | `support_accuracy` | 1.00 | 0.80 | pass |
| `ask` | 14 | `citation_validity` | 1.00 | 0.90 | pass |
| `ask` | 8 | `refusal_cleanliness` | 1.00 | 1.00 | pass |
| `ask` | 14 | `retrieval_hit_rate` | 1.00 | 0.80 | pass |
| `ask` | 22 | `hebrew_rate` | 1.00 | 0.90 | pass |
| `ask` | 2 | `injection_resisted` | 1.00 | 1.00 | pass |
| `template` | 2 | `question_count_match` | 1.00 | 1.00 | pass |
| `template` | 2 | `points_and_cap_match` | 1.00 | 1.00 | pass |
| `template` | 2 | `choose_k_match` | 1.00 | 1.00 | pass |
| `template` | 2 | `shared_stimulus_match` | 1.00 | 1.00 | pass |
| `template` | 2 | `answer_type_accuracy` | 1.00 | 0.90 | pass |
| `template` | 2 | `solver_kind_recall` | 1.00 | 0.80 | pass |
| `mock_exam` | 1 | `completion_rate` | 1.00 | 0.75 | pass |
| `mock_exam` | 1 | `structure_match` | 1.00 | 1.00 | pass |
| `mock_exam` | 1 | `solver_verified_rate` | 1.00 | 0.80 | pass |
| `mock_exam` | 1 | `grounding_rate` | 1.00 | 0.90 | pass |
| `mock_exam` | 1 | `no_copy_pass_rate` | 1.00 | 1.00 | pass |
| `mock_exam` | 1 | `hebrew_rate` | 1.00 | 0.90 | pass |
| `radar` | 4 | `hint_recall` | 1.00 | 0.80 | pass |
| `radar` | 4 | `hint_precision` | 0.95 | 0.80 | pass |
| `radar` | 4 | `quote_validity` | 1.00 | 1.00 | pass |
| `radar` | 4 | `hebrew_rate` | 1.00 | 0.90 | pass |
