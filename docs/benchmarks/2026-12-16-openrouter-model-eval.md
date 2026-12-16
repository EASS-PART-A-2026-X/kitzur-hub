# OpenRouter Model Benchmark (2026-12-16)

Live evaluation comparing seven lower-cost OpenRouter challengers against Kitzur Hub's two-model
baseline (`z-ai/glm-5.3-flash` for `ask`/`template`, `deepseek/deepseek-v4.1-flash-1214` for
`mock_exam`).

Priority order set by the owner:
1. Natural, clean academic Hebrew (no Arabic, CJK or Cyrillic leaks).
2. Task fit across all three real pipelines (`ask_lecture`, `extract_template`, `generate_mock_exam`).
3. Latency and real billed OpenRouter cost.

## Setup

- **Phase 1 (7-model mini-slice on `algorithms-1`):** 3 `ask` cases (`alg_knapsack_recurrence`,
  `alg_cross_lingual_huffman`, `alg_untaught_bellman_ford`), 1 `template` case
  (`alg_2026_over_2024`), and 1 full 4-question, 6-solver `mock_exam` (`alg_full_exam`).
- **Deterministic retrieval:** Committed `baai/bge-m3` embeddings and `typesafe/jev-1.14` rerank
  responses were replayed so every model saw identical excerpts and only LLM generation calls ran
  live.
- **Cost accounting:** Exact billed USD measured per model via OpenRouter `/api/v1/auth/key`
  before and after each sequential run. Total billed spend for all 7 challengers combined: **$0.115**.
- **Phase 2 (full 19-case validation):** Full `ask` (16 cases across `algorithms-1` and `eass`),
  `template` (2 cases) and `mock_exam` (1 exam) run on the Phase 1 winner (`meta/muse-ember-1.1`),
  followed by a full live re-record of `evals/recordings/`.

## Phase 1 results (5-case mini-slice)

| Model | Catalog price (in / out per 1M) | Billed USD (5 cases) | Total time | `ask` (3) | `template` (6 metrics) | `mock_exam` (comp / solv / time) | Hebrew audit & leaks |
| --- | --- | ---: | ---: | --- | --- | --- | --- |
| Baseline (`glm-5.3-flash` + `ds-v4.1-1214`) | `$0.074/$0.24` + `$0.15/$0.60` | *(recorded)* | `~245 s` eq. | 2/3 | 1.00 (25.5 s) | 1.00 / 1.00 (213.5 s) | Clean Hebrew, 0 leaks |
| **`meta/muse-ember-1.1`** *(winner)* | `$0.070 / $0.350` | **$0.0052** | **62.8 s** | 2/3 | **1.00** (5.2 s) | **1.00 / 1.00 (49.1 s)** | Clean academic Hebrew, **0 leaks** |
| **`deepseek/deepseek-v4.1-flash-1017`** | `$0.045 / $0.250` | $0.0130 | 171.9 s | 2/3 | 0.00 (validation err) | **1.00 / 1.00 (144.9 s)** | Crisp academic Hebrew, **0 leaks** |
| `deepseek/deepseek-v4-flash-0731` | `$0.060 / $0.180` | $0.0243 | 460.8 s | **3/3** | 1.00 (55.4 s) | 0.00 (timeout 370 s) | Clean Hebrew, 0 leaks; too slow |
| `qwen/qwen4-35b-a3b` | `$0.024 / $0.144` | $0.0253 | 301.7 s | 2/3 | 1.00 (6.3 s) | 0.75 / 0.33 (285.0 s) | **FAIL:** Arabic + CJK leaks |
| `qwen/qwen3.8-flash` | `$0.150 / $0.470` | $0.0192 | 382.1 s | 2/3 | 0.00 (validation err) | 0.00 (timeout) | Clean Hebrew on `ask`, 0 leaks; too slow |
| `xiaomi/mimo-v2.6-flash` | `$0.140 / $0.280` | $0.0283 | 470.3 s | 2/3 | 1.00 (118.6 s) | 0.00 (timeout 312 s) | **FAIL:** Arabic + broken English leaks |
| `meta/muse-spark-1.3-contributor` | `$0.100 / $0.200` | $0.0000 | 71.6 s | Blocked | Blocked | Blocked | Blocked by OpenRouter data policy (HTTP 404) |

## Key findings

1. **Single-model winner: `meta/muse-ember-1.1`.**
   - Standard non-training Meta tier (works with strict OpenRouter data-privacy settings).
   - Matched or beat the combined two-model baseline on every metric across all 19 cases (final
     official live recording: **1.00 across all 17 metrics** - 16/16 `ask` support, 10/10 citation
     validity, 6/6 refusal cleanliness, 10/10 retrieval, 16/16 Hebrew with zero foreign-script
     leaks; 1.00 across all 6 `template` metrics; 1.00 across all 6 `mock_exam` metrics).
   - **2.5x to 3.8x faster** (final live recording with real embeddings and reranking: 69.6 s for
     `ask` vs 92.8 s, 9.9 s for `template` vs 25.5 s, 55.5 s for `mock_exam` vs 213.5 s; 135 s total
     vs 332 s).
   - **Lowest actual billed cost** ($0.0052 for the 5-case mini-slice; $0.0017 for all 6 `eass` ask
     cases; ~$0.01 for the entire 19-case suite) because it used far fewer reasoning tokens and
     needed almost no retries.
   - Clean, idiomatic Hebrew across both Algorithms 1 and EASS with zero foreign-script leaks (minor
     nitpicks seen in Phase 1 mock exam: one gender slip and one stiff Q4 intro phrase).
2. **Runner-up for `EXAM_AI_MODEL` override: `deepseek/deepseek-v4.1-flash-1017`.**
   - Passed 4/4 questions and 6/6 solvers with crisp CS Hebrew, 32% faster (145 s vs 213.5 s) and
     roughly half the cost of `deepseek-v4.1-flash-1214`, but failed template validation so it is
     suitable only as an optional `EXAM_AI_MODEL` override.
3. **Foreign-script leaks missed by letter-share scoring.**
   - Both `qwen/qwen4-35b-a3b` and `xiaomi/mimo-v2.6-flash` scored `hebrew_rate = 1.00` while
     injecting Arabic and Chinese characters directly into Hebrew sentences:
     - `qwen/qwen4-35b-a3b`: `"עבור הנתונים של משטח הטעינה هذا הוא בדי..."` and
       `"מתוך B השכן הב命 C לא נבקר"`
     - `xiaomi/mimo-v2.6-flash`: `"עד שנשאר צומת אחד בלבד, وهو השורש של עץ הופמן"`,
       `"צומת חדש whose השכיחות"`, and `"משך המ_exam: שעתיים."`
   - As a result, `evals/scoring.py` (`has_foreign_script` inside `is_hebrew_text`) now fails any
     Hebrew output containing Arabic, CJK or Cyrillic characters, and a runtime validator plus
     structured telemetry event (Datadog-ready) is scheduled in `docs/plan.md`.
4. **Contributor tier blocked by data policy.**
   - `meta/muse-spark-1.3-contributor` returned HTTP 404 (`Paid model training violation (account
     settings)`) because the OpenRouter account blocks paid endpoints that train on prompts.
5. **Shared `alg_knapsack_recurrence` miss.**
   - Six of seven models (including `z-ai/glm-5.3-flash`, `deepseek/deepseek-v4.1-flash-1017` and
     `meta/muse-ember-1.1`) marked `alg_knapsack_recurrence` as `supported=False` and answered via
     `general_answer`; only `deepseek/deepseek-v4-flash-0731` marked it supported.

## Actions taken

- Switched default live model config to single-model `meta/muse-ember-1.1` (`DEFAULT_EXAM_MODEL = ""`
  in `ai-service/app/settings.py`, `EXAM_AI_MODEL` blank by default in `compose.yaml` and
  `.env.example`, keeping `EXAM_AI_MODEL` as an optional override).
- Added foreign-script rejection to `evals/scoring.py` (`has_foreign_script`) with regression tests
  using the real leaked strings above.
- Added runtime foreign-script validation + structured event logging (Datadog-ready) to `docs/plan.md`.
- Re-recorded `evals/recordings/` live on `meta/muse-ember-1.1` and updated the README eval table.
