# Design Spec: Stages 3.7, 3.8a, and 3.8b (Exam Templates and Mock Exams)

Date: 2026-12-15
Target branches: `ex3/3.7-exam-templates`, `ex3/3.8a-mock-exam-backend`, `ex3/3.8b-mock-exam-frontend`
Depends on: Stage 3.5 (Question model v2 + grading), Stage 3.6 (Solver library), PR #30 (`on_commit` hook + unified solver keys)

---

## 1. Locked Design Decisions

Every decision below is agreed with the owner and will be appended to `docs/decisions.md` as each stage ships:

1. **Material recency and PDF image notice (3.7):** Optional `exam_year` (int) and `exam_term` (`sem_a_moed_a`, `sem_a_moed_b`, `sem_a_moed_c`, `sem_b_moed_a`, `sem_b_moed_b`, `sem_b_moed_c`, `summer_moed_a`, `summer_moed_b`) on `Material`, plus `image_count` extracted from PDFs during upload so the UI can warn the user to review diagram-based parts.
2. **Template editor and seeded demo course (3.7):** Full Night Studio visual form editor (no raw JSON) plus manual template creation. Fresh seed adds `"Algorithms 1 (demo)"` alongside EASS with synthetic Hebrew lecture transcripts, a synthetic past exam (`2026`, `sem_b_moed_a`), and a **pre-confirmed** `ExamTemplate` (re-extractable anytime).
3. **Solver-derived stimuli and tie rejection (3.8a):** For solver-backed parts, the AI outputs a structured `solver_input` plus Hebrew framing (prompt, title, labels); the **backend builds the `Stimulus`** (table, graph, string) directly from `solver_input` so displayed math and solver math can never drift. Variants where the 3.6 solver reports `tie_broken == True` on order/set-sensitive outputs are rejected and retried.
4. **Per-question generation, shared stimuli, and partial-exam survival (3.8a):**
   - Questions generate one at a time in topological dependency order (`shares_stimulus_with` parent first, passing its scenario and stimuli into the dependent's prompt).
   - Each question has up to 2 retries (receiving the concrete failure reason).
   - On a non-solver double-solve mismatch, drop that part if the question still has valid parts (recalculating points/choose_k and recording a warning); otherwise retry the question.
   - If a parent question fails all retries, skip its dependent question and record both in `warnings`.
   - Save the exam if at least `ceil(template_questions / 2)` (minimum 1) questions succeed, recalculating `max_points` and `cap_points` and attaching structured `warnings`. Fail the job only if fewer than half succeed.
5. **Separate mock exam tables and per-part Save to Practice (3.8a/3.8b):** `MockExam`, `MockExamQuestion`, and `MockExamAttempt` live in dedicated tables reusing `kitzur_contracts.questions.PartSpec`, `Stimulus`, and `backend/app/grading.py`. "Save to Practice" copies a single chosen part (with its question stem, referenced and shared stimuli, and rewatch grounding) into the Practice `Question` table.
6. **Exam-taking UX (3.8b):** Server-persisted `started_at`, `localStorage` draft auto-save across reloads, soft countdown timer (accent warning when low, non-locking banner at `00:00`), multiple attempts per mock exam, two-step submit then rubric self-grading matching 3.5.

---

## 2. End-to-End Architecture

```mermaid
flowchart TD
    M["Past Exam Materials<br/>(exam_year, exam_term, image_count)"] --> EX["3.7 Job: extract_template<br/>(newest exam primary, older downweighted)"]
    EX -->|"on_commit"| T["ExamTemplate<br/>(confirmed = false -> owner edits -> true)"]
    T -->|"confirmed"| GEN["3.8a Job: generate_mock_exam<br/>(topological per-question loop)"]
    L["Lecture Segments<br/>(FTS5 retrieval)"] --> GEN
    M -->|"no-copy n-gram check"| GEN
    GEN -->|"solver_kind != none"| SOLV["3.6 Backend Solvers<br/>(build Stimulus + verify key + reject ties)"]
    GEN -->|"solver_kind == none"| DBL["AI Independent Second Solve<br/>(mismatch drops part or retries)"]
    SOLV -->|"on_commit (if >= half pass)"| ME["MockExam + MockExamQuestion<br/>(+ warnings if partial)"]
    DBL -->|"on_commit (if >= half pass)"| ME
    ME --> RUN["3.8b Timed Runner<br/>(soft timer + localStorage draft)"]
    RUN -->|"submit + rubric ticks"| GR["3.5 grading.py<br/>(capped score + topic breakdown)"]
    GR -->|"Save part to Practice"| PR["Practice Question Table"]
    GR -->|"Rewatch MM:SS"| LEC["LecturePage ?seg=N"]
```

---

## 3. Stage 3.7: Exam Templates + Seeded "Algorithms 1 (demo)" Course

### 3.7.1 Material Recency and PDF Image Count
- **Enum (`backend/app/models/material.py`):**
  - `ExamTerm(StrEnum)`: `SEM_A_MOED_A = "sem_a_moed_a"`, `SEM_A_MOED_B = "sem_a_moed_b"`, `SEM_A_MOED_C = "sem_a_moed_c"`, `SEM_B_MOED_A = "sem_b_moed_a"`, `SEM_B_MOED_B = "sem_b_moed_b"`, `SEM_B_MOED_C = "sem_b_moed_c"`, `SUMMER_MOED_A = "summer_moed_a"`, `SUMMER_MOED_B = "summer_moed_b"` (so Semester B Moed A orders newer than Semester A Moed A in the same year).
- **New columns on `Material` (Alembic `0004_exam_templates.py`):**
  - `exam_year: int | None` (nullable, validated `2000 <= year <= 2100`).
  - `exam_term: ExamTerm | None` (nullable).
  - `image_count: int | None` (nullable, `>= 0`; populated for PDFs via `sum(len(page.images) for page in reader.pages)` in `extract_pdf`, `None` for `.txt`/`.md`).
- **Validation:** `exam_year` and `exam_term` are only accepted when `kind == MaterialKind.PAST_EXAM` (clearing them if `PATCH /materials/{id}` switches `kind` to `syllabus`, or rejecting with 422 if explicitly passed on a syllabus).
- **Recency ordering helper (`order_past_exams`):** sorts `PAST_EXAM` rows newest first by `(exam_year is not None, exam_year or 0, term_rank, created_at, id)` where `summer_moed_b > summer_moed_a > sem_b_moed_c > ... > sem_a_moed_a > None`.
- **API updates:**
  - `POST /courses/{course_id}/materials` accepts optional form fields `exam_year` and `exam_term`.
  - `PATCH /materials/{id}` accepts optional `exam_year` and `exam_term` (both nullable so the user can clear them).
  - `MaterialPublic` and `MaterialDetail` expose `exam_year`, `exam_term`, and `image_count`.

### 3.7.2 Shared Contracts (`contracts/kitzur_contracts/templates.py`)
Single source of truth imported by both `backend/` and `ai-service/`:

- **`SolverKind(StrEnum)`:**
  - `NONE = "none"`
  - `KNAPSACK_01_VALUE = "knapsack_01_value"` (requires `FINAL` + `NUMBER`)
  - `KNAPSACK_01_ITEMS = "knapsack_01_items"` (requires `FINAL` + `SEQUENCE`)
  - `KMP_PREFIX = "kmp_prefix"` (requires `FINAL` + `SEQUENCE`)
  - `PRIM_ORDER = "prim_order"` (requires `FINAL` + `EDGE_LIST`)
  - `MST_EDGE_THRESHOLD = "mst_edge_threshold"` (requires `FINAL` + `NUMBER`)
  - `HUFFMAN_AVG_BITS = "huffman_avg_bits"` (requires `FINAL` + `NUMBER`)
  - `BFS_ORDER = "bfs_order"` (requires `FINAL` + `SEQUENCE`)
  - `DFS_ORDER = "dfs_order"` (requires `FINAL` + `SEQUENCE`)
  - Map `SOLVER_FINAL_FORMAT: dict[SolverKind, FinalFormat]` enforces exact alignment between `solver_kind` and `final_format`.
- **`TemplatePart(BaseModel)`** (`extra="forbid"`):
  - `id: ShortId`
  - `label: str` (e.g. `"א"`, `"1"`, max `PART_LABEL_MAX`)
  - `points: Points`
  - `pattern: str` (short description of what the part tests, e.g. `"בניית טבלת תכנות דינמי ומציאת ערך אופטימלי"`, 1..300 chars)
  - `stimulus_kind: StimulusKind | None = None`
  - `answer_type: AnswerType | None = None` (`None` only when `sub_parts` is non-empty, matching `PartSpec`)
  - `final_format: FinalFormat | None = None` (required iff `answer_type == AnswerType.FINAL`)
  - `solver_kind: SolverKind = SolverKind.NONE` (must be `NONE` unless `answer_type == AnswerType.FINAL` and `final_format == SOLVER_FINAL_FORMAT[solver_kind]`)
  - `sub_parts: list[TemplatePart] = []` (max 1 level deep, unique IDs, sum of sub-part points equals `points`)
- **`TemplateQuestion(BaseModel)`** (`extra="forbid"`):
  - `id: ShortId` (e.g. `"q1"`, `"q2"`)
  - `topic: str` (1..`TOPIC_MAX`)
  - `choose_k: int | None = None` (`1 <= choose_k < len(parts)` when set)
  - `shares_stimulus_with: ShortId | None = None` (must reference an earlier question ID in the same template; no self-ref or cycles)
  - `parts: list[TemplatePart]` (`min_length=1`, `max_length=MAX_PARTS`, unique part/sub-part IDs across the question)
- **`ExamTemplateSpec(BaseModel)`** (`extra="forbid"`):
  - `duration_minutes: int` (`15 <= duration_minutes <= 360`)
  - `cap_points: float` (`> 0`, `<= computed total_points`, where `total_points = sum(question_points(q))`)
  - `rules: list[str]` (0..12 short rule bullets, e.g. `"חומר פתוח"`, `"הניקוד המרבי במבחן הוא 100"`)
  - `questions: list[TemplateQuestion]` (`1 <= len <= 12`, unique question IDs)
  - Helper `template_total_points(spec)` computes the exact sum of question max points (respecting each question's `choose_k`).

### 3.7.3 Backend Storage, Migration, Pipeline, and API
- **Table `ExamTemplate` (`backend/app/models/exam_template.py`):**
  - `id: int | None` (PK)
  - `course_id: int` (FK `course.id`, `ondelete="CASCADE"`, **unique** - one template per course)
  - `spec: ExamTemplateSpec` (`TypedJson`)
  - `source_material_ids: list[int]` (`TypedJson`, IDs of past exams used in extraction; empty if manual)
  - `confirmed: bool = False`
  - `confirmed_at: datetime | None = None` (`UTCDateTime`)
  - `updated_at: datetime` (`UTCDateTime`)
- **Migration `0004_exam_templates.py`:** adds `exam_year`, `exam_term`, `image_count` to `material`, creates `examtemplate` table with unique index on `course_id`. Clean downgrade drops `examtemplate` and the 3 columns.
- **Job & Events:**
  - `JobKind.EXTRACT_TEMPLATE = "extract_template"`
  - New typed `JobEventData` variants in `backend/app/events.py`:
    - `MaterialsLoaded(exams: int, newest_material_id: int)`
    - `TemplateSaved(questions: int, parts: int, total_points: float)`
  - Concurrency guard: at most one active (`queued` / `running`) `EXTRACT_TEMPLATE` job per course (`409 Conflict`).
- **Pipeline `extract_template` (`backend/app/pipelines/extract_template.py`):**
  1. Loads course's `PAST_EXAM` materials ordered newest first (`order_past_exams`). If none exist, route rejects synchronously with `422` before enqueueing.
  2. Emits `MaterialsLoaded`.
  3. Builds request for AI service: full text of the newest exam (capped at prompt budget `60_000` chars so 18-page exams with worked solutions are read end-to-end) + condensed excerpts of up to 2 older exams (`12_000` chars each) with descending weight metadata (`1.0`, `0.5`, `0.25`) for topic weights and pattern examples.
  4. Streams `/templates/extract` NDJSON events -> records `AIRequestSent`, `CharsReceived`, `ValidatorRetried`.
  5. Returns `PipelineResult(..., on_commit=save_template)` which upserts `ExamTemplate` (`confirmed=False`, `confirmed_at=None`, updating `spec`, `source_material_ids`, `updated_at`) atomically with job `DONE` and `TemplateSaved`.
- **Routes (`backend/app/routers/exam_templates.py`):**
  - `GET /courses/{course_id}/exam-template` -> `ExamTemplatePublic | None` (200 with `null` or 404? Better: `GET` returns `404` when none exists, or `ExamTemplatePublic` when present - consistent with REST and easy for React Query to treat 404 or use a dedicated status wrapper; actually returning `ExamTemplatePublic` with `404` vs `200 null`: let's return `ExamTemplateState(template: ExamTemplatePublic | None, past_exam_count: int)` on `GET /courses/{course_id}/exam-template` so the page gets both template and past-exam readiness in one clean 200 without noisy 404 console errors!).
  - `PUT /courses/{course_id}/exam-template` -> upserts `ExamTemplate` manually or saves user edits (`spec: ExamTemplateSpec`; editing resets `confirmed` unless `confirm: true` is passed, or dedicated confirm button).
  - `POST /courses/{course_id}/exam-template/confirm` -> sets `confirmed=True`, `confirmed_at=now()`, returns `ExamTemplatePublic`.
  - `POST /courses/{course_id}/exam-template/extract` -> checks `RequireAI`, verifies course has >= 1 `PAST_EXAM` material (`422` if none), checks no active extract job (`409`), enqueues `JobKind.EXTRACT_TEMPLATE`, returns `202 JobPublic`.
  - `DELETE /courses/{course_id}/exam-template` -> deletes template (204).

### 3.7.4 AI Service (`ai-service/app/agents/template.py`)
- Endpoint: `POST /templates/extract` streaming `TemplateStreamEvent` NDJSON (`started`, `progress`, `retry`, `result`, `error`).
- Pydantic AI agent returning `ExamTemplateSpec` directly (so every contract invariant - unique IDs, sub-part point sums, valid `solver_kind` + `final_format`, valid `shares_stimulus_with`, `cap_points <= total_points` - is validated by Pydantic AI with max 1 retry).
- `AI_MODEL=test`: deterministic `FunctionModel` returning the canonical 4-question Algorithms 1 template (Q1+Q2 shared-stimulus Knapsack ladder, Q3 choose 2 of 3 graph proofs, Q4 choose 2 of 3 compute-and-explain: Huffman, MST/Prim, KMP) so tests and offline demos exercise the full streaming + `on_commit` path.

### 3.7.5 Seeded `"Algorithms 1 (demo)"` Course (`backend/app/seed_data/algorithms1/`)
- Added in `backend/app/seed.py` right next to the existing EASS course on a fresh DB:
  - **Course:** `name="אלגוריתמים 1 (דמו)"`, `code="ALG-101"`, `semester="2026B"`, `exam_date` set relative or fixed in 2027 so the Desk countdown is active during grading.
  - **3 synthetic Hebrew lecture transcripts** (in `seed_data/algorithms1/`, anonymized format with `מרצה:` speaker labels and `MM:SS` timestamps):
    1. `alg-lecture-01.transcript.md`: Dynamic Programming and 0/1 Knapsack (subproblem definition, recurrence, DP table trace, item reconstruction, greedy counterexample).
    2. `alg-lecture-02.transcript.md`: Graphs, BFS/DFS trees, and MST (cut property, Prim's algorithm, edge-in-every-MST threshold condition, common prove/disprove graph pitfalls).
    3. `alg-lecture-03.transcript.md`: Greedy Huffman Coding and KMP String Matching (prefix-free codes, average code length, KMP prefix function pi).
    - Indexed into `segment_fts` on seed so Ask the lecture and 3.8a grounding retrieval work immediately.
  - **1 synthetic past exam material** (`past_exam`, `exam_year=2026`, `exam_term=sem_b_moed_a`, `alg-2026-sem-b-moed-a.txt`): written in Hebrew in the exact 4-question, 105-capped-at-100 structure of the Algorithms 1 exam (completely synthetic scenarios, zero real exam text).
  - **1 pre-confirmed `ExamTemplate`** matching the synthetic exam (with `solver_kind` wired to `knapsack_01_value`, `knapsack_01_items`, `huffman_avg_bits`, `mst_edge_threshold`, `prim_order`, `kmp_prefix`). Graders can immediately edit it, re-extract it from the past exam, or jump straight into 3.8b mock exams.

### 3.7.6 Frontend (3.7, Night Studio RTL)
- **Navigation:**
  - Add `"exams"` to `COURSE_SECTIONS` in `frontend/src/config/constants.ts`, route `/courses/:courseId/exams` -> `ExamsPage`.
  - Update `pickNextStep` (`frontend/src/lib/nextStep.ts`): 3rd branch checks exam readiness:
    - Past exam exists, no confirmed template -> "אשר תבנית מבחן" linking to `/exams`.
    - Confirmed template exists -> "מבחן לדוגמה" linking to `/exams`.
    - Neither -> keep linking to Practice.
- **Materials UI updates (`MaterialsPage.tsx`):**
  - Upload form: when `kind === "past_exam"`, show optional `exam_year` (number input) and `exam_term` (`Select`: מועד א / מועד ב / מועד ג).
  - Edit modal: allow updating `exam_year` / `exam_term` on past exams.
  - Material row: display year/term tag (e.g. `2026 · מועד א`) and, when `image_count > 0`, a subtle muted notice (`זוהו X איורים ב-PDF - בדוק חלקי גרפים וטבלאות בתבנית`).
- **ExamsPage (`frontend/src/pages/ExamsPage.tsx`):**
  - Empty state (no template yet):
    - If course has past exams: prominent CTA **"חלץ תבנית ממבחני עבר"** (triggers `POST /exam-template/extract` with live SSE step progress) + secondary **"צור תבנית ידנית"**.
    - If no past exams: prompt to upload a past exam (link to Materials) + **"צור תבנית ידנית"**.
  - Template view & visual editor (`components/exams/TemplateEditor.tsx`, `TemplateQuestionCard.tsx`, `TemplatePartRow.tsx`):
    - Status strip: Draft ("טיוטה - ממתין לאישור") vs Confirmed ("מאושר לשימוש"), total points vs cap, duration, and actions: **Confirm** (primary yellow accent when unconfirmed), **Save edits**, **Re-extract from past exams** (with confirm dialog if edited), **Delete**.
    - Top-level fields: duration (minutes), cap points, rules list (add/remove bullets).
    - Per-question cards: topic, mandatory vs `choose_k`, optional `shares_stimulus_with` dropdown (earlier questions only), add/remove/reorder questions.
    - Per-part rows (and 1-level sub-parts): label, points, pattern description, stimulus kind, answer type, conditional `final_format`, conditional `solver_kind` (filtered to formats matching `final_format` or auto-setting `final_format`).
    - Client-side inline validation matching contract rules so invalid point sums or choose_k values are caught clearly before saving.
  - In 3.7, once confirmed, show a clean placeholder note under the template ("התבנית מוכנה ליצירת מבחן לדוגמה") which 3.8b replaces with the Generate Mock Exam CTA and exam list.

---

## 4. Stage 3.8a: Mock Exam Backend (Per-Question Generation, Solvers, API)

### 4.1 Shared Contracts (`contracts/kitzur_contracts/solver_inputs.py` and `mock_exams.py`)
- **Typed `SolverInput` discriminated union (`solver_kind` discriminator):**
  - `KnapsackSolverInput`: `items: list[KnapsackItemSpec]`, `capacity: int`, `table_title: str`, `item_col: str`, `weight_col: str`, `value_col: str` (shared by `knapsack_01_value` and `knapsack_01_items`).
  - `KmpSolverInput`: `pattern: str`, `title: str`, `label: str | None`.
  - `PrimSolverInput`: `nodes: list[str]`, `edges: list[WeightedEdgeSpec]`, `start: str`, `title: str`.
  - `MstThresholdSolverInput`: `nodes: list[str]`, `edges: list[WeightedEdgeSpec]`, `variable_u: str`, `variable_v: str`, `variable_label: str = "X"`, `title: str`.
  - `HuffmanSolverInput`: `symbols: list[HuffmanSymbolSpec]`, `tie_rule: HuffmanTieRule = LEXICOGRAPHIC`, `title: str`, `symbol_col: str`, `freq_col: str`.
  - `BfsSolverInput` / `DfsSolverInput`: `nodes: list[str]`, `adjacency: dict[str, list[str]]`, `directed: bool`, `start: str`, `title: str`.
  - Note: a single question can attach a `solver_bundles: dict[ShortId, SolverInput]` (keyed by stimulus ID) and each solver-backed part references its `stimulus_id` + `solver_kind`. That way Q1 can attach one `KnapsackSolverInput` under stimulus ID `"s1"`, and both Part `a` (`knapsack_01_value`) and Part `b` (`knapsack_01_items`) reference `"s1"` and are verified against the exact same knapsack instance!
- **`ExamWarning(BaseModel)`:**
  - `code: ExamWarningCode` (`PART_DROPPED_DOUBLE_SOLVE`, `QUESTION_DROPPED_VERIFICATION`, `QUESTION_SKIPPED_PARENT_FAILED`, `CAP_ADJUSTED`)
  - `question_id: str`
  - `part_id: str | None = None`
  - `detail: str`

### 4.2 Deterministic Stimulus Builder & Solver Verifier (`backend/app/exam_solvers.py`)
For each `stimulus_id -> SolverInput` on a generated question:
1. **Build `Stimulus` deterministically:**
   - `KnapsackSolverInput` -> `TableStimulus` (rows of `[item.name, str(item.weight), str(item.value)]` + caption with capacity `W = {capacity}`).
   - `HuffmanSolverInput` -> `TableStimulus` (rows of `[symbol, weight]`).
   - `KmpSolverInput` -> `StringStimulus(value=pattern, indexed=True)`.
   - `PrimSolverInput` -> `GraphStimulus(directed=False, nodes=..., edges=...)`.
   - `MstThresholdSolverInput` -> `GraphStimulus(directed=False, nodes=..., edges=[..., GraphEdge(source=u, target=v, weight=variable_label)])`.
   - `BfsSolverInput` / `DfsSolverInput` -> `GraphStimulus(directed=directed, nodes=..., edges=...)`.
   - These backend-built stimuli replace/supply the referenced stimulus IDs on the question, making stimulus-vs-solver drift impossible.
2. **Run 3.6 solver & check uniqueness:**
   - Calls the matching function in `backend/app/solvers/`.
   - Rejects `SolverInputError` or `key is None` (e.g., bridge edge with no finite threshold).
   - Rejects `tie_broken == True` on `knapsack_01_items`, `prim_order`, and `huffman_avg_bits` (so every generated exam question has a single unambiguous optimal answer).
3. **Compare AI's proposed `final_key` with solver's computed `FinalKey`:**
   - Must match (using `AVERAGE_BITS_TOLERANCE` for `huffman_avg_bits`, exact equality for others).
   - Any disagreement returns a structured mismatch reason (e.g. `"knapsack_01_value mismatch"`) that triggers a per-question retry.
   - Note: even when they agree, the backend persists the solver's canonical `FinalKey`.

### 4.3 Per-Question Pipeline (`backend/app/pipelines/generate_mock_exam.py`)
- `JobKind.GENERATE_MOCK_EXAM = "generate_mock_exam"`
- Timeout: `MOCK_EXAM_PIPELINE_TIMEOUT_SECONDS = 300` (each step emits an event and renews the lease).
- Concurrency guard: at most one active `GENERATE_MOCK_EXAM` job per course (`409 Conflict`).
- **New `JobEventData` variants (`backend/app/events.py`):**
  - `ExamPlanBuilt(total_questions: int, template_id: int)`
  - `QuestionStarted(index: int, total: int, question_id: str, topic: str)`
  - `QuestionRetried(index: int, total: int, question_id: str, retry: int, reason: str)`
  - `QuestionVerified(index: int, total: int, question_id: str, solver_parts: int, double_solved_parts: int, citations: int)`
  - `QuestionDropped(index: int, total: int, question_id: str, reason: str)`
  - `MockExamSaved(mock_exam_id: int, questions_saved: int, questions_total: int, warnings: int)`
- **Step-by-step execution:**
  1. Load course's confirmed `ExamTemplate` (route rejects with `422` if missing or unconfirmed) and course's past exam texts (for no-copy check and style examples).
  2. Sort template questions topologically by `shares_stimulus_with` (preserving original template order among independent questions). Emit `ExamPlanBuilt`.
  3. Maintain `verified_questions: dict[str, VerifiedQuestion]` and `warnings: list[ExamWarning]`.
  4. For each template question `tq` (`index = 1..total`):
     - If `tq.shares_stimulus_with` is set and its parent is NOT in `verified_questions`: record `QUESTION_SKIPPED_PARENT_FAILED`, emit `QuestionDropped`, continue.
     - Emit `QuestionStarted`.
     - Retrieve top lecture excerpts for `tq.topic` + part patterns via existing FTS5 `search` (`ctx.engine`).
     - Run up to `1 + MAX_QUESTION_RETRIES` (total 3) attempts:
       - Call AI service `POST /exams/generate-question` with: `tq`, parent scenario/stimuli (if shared), retrieved lecture excerpts, past exam style excerpt, and previous `retry_feedback` (if retrying). Stream progress events (`CharsReceived`).
       - **Check 1 (Structure):** validate `PartSpec`, stimuli, `choose_k`, and rubric parts (3..5 items summing to part points).
       - **Check 2 (Grounding):** verify every `PartGrounding` quote exists verbatim in the retrieved lecture excerpts (same quote check as 3.4); require at least 1 valid grounded citation when the course has lecture segments.
       - **Check 3 (No copying):** compute normalized 5-gram Jaccard / containment overlap of the question prompt + part prompts against the course's `PAST_EXAM` texts; reject if overlap `> NO_COPY_OVERLAP_MAX` (0.45).
       - **Check 4 (Solver parts):** run `exam_solvers.verify_and_build_stimuli(...)` for every `solver_kind != none` part. Reject on `SolverInputError`, `tie_broken`, or key mismatch.
       - **Check 5 (Non-solver `choice`/`final` parts):** call AI service `POST /exams/solve-parts` (independent call with keys stripped, receiving only question prompt, stimuli, and part prompts/options). Compare each returned answer to the draft key:
         - On mismatch: if retries remain, retry the whole question with feedback.
         - On final attempt: drop the mismatched part(s) if the remaining parts keep the question valid (adjusting `choose_k` if `choose_k >= remaining_parts`, recalculating points, appending `PART_DROPPED_DOUBLE_SOLVE` warning). If no valid parts remain, fail the question.
       - On success: store in `verified_questions`, emit `QuestionVerified`, break retry loop.
       - On retryable failure: emit `QuestionRetried` and loop.
     - If all attempts failed: append `QUESTION_DROPPED_VERIFICATION`, emit `QuestionDropped`.
  5. **Survival threshold check:**
     - `min_required = max(1, math.ceil(len(template.questions) / 2))`
     - If `len(verified_questions) < min_required`: raise non-retryable failure (`FailureReason.AI_BAD_OUTPUT`) so the job fails cleanly without saving a broken exam.
  6. **Recalculate points & cap:**
     - Recompute `total_points` from surviving questions (preserving original template question order).
     - `cap_points = min(template.spec.cap_points, total_points)` (if reduced, append `CAP_ADJUSTED` warning).
  7. **Atomic save via `on_commit`:**
     - Insert `MockExam` + `MockExamQuestion` rows (remapping `shared_stimulus_from_id` to the saved parent `MockExamQuestion.id`), emit `MockExamSaved`, and return `{"mock_exam_id": exam.id}` in `job.result`.

### 4.4 AI Service Endpoints (3.8a)
- `POST /exams/generate-question` (streaming NDJSON): generates one `GeneratedQuestionDraft` (prompt, topic, non-solver stimuli, `solver_bundles`, parts with keys/rubrics/grounding).
- `POST /exams/solve-parts` (streaming NDJSON): independent solver pass for non-solver `choice` and `final` parts of one question (receives `PartPublic` + stimuli only, never sees the generated keys).
- `AI_MODEL=test`: deterministic `FunctionModel`s producing valid, non-copying, grounded, solver-consistent Algorithms 1 variants for all 4 questions (including a Q1/Q2 shared Knapsack pair, Q3 choose-2-of-3 graph claims, and Q4 choose-2-of-3 Huffman/MST-threshold/Prim/KMP), with `solve-parts` agreeing on all non-solver parts.

### 4.5 Database Tables (`0005_mock_exams.py`) and API Routes
- **Tables (`backend/app/models/mock_exam.py`):**
  - `MockExam`: `id`, `course_id` (FK cascade), `template_id` (FK `examtemplate.id`, `ondelete="SET NULL"`), `title` (auto-generated e.g. `"מבחן לדוגמה #1"` or custom), `duration_minutes`, `total_points`, `cap_points`, `rules: list[str]` (`TypedJson`), `warnings: list[ExamWarning]` (`TypedJson`), `created_at` (`UTCDateTime`).
  - `MockExamQuestion`: `id`, `mock_exam_id` (FK cascade), `position: int` (1-based), `template_question_id: str`, `prompt`, `topic`, `choose_k: int | None`, `shared_stimulus_from_id: int | None` (FK `mockexamquestion.id`, `ondelete="SET NULL"`), `points: float`, `stimuli: list[Stimulus]`, `parts: list[PartSpec]`.
  - `MockExamAttempt`: `id`, `mock_exam_id` (FK cascade), `status: ExamAttemptStatus` (`in_progress` | `submitted`), `started_at` (`UTCDateTime`), `submitted_at: datetime | None` (`UTCDateTime`), `answers: dict[int, list[PartAnswer]]` (keyed by `mock_exam_question.id`), `question_results: list[QuestionGradeResult]` (`TypedJson`), `earned_points: float | None`, `capped_points: float | None`, `max_points: float`, `topic_scores: list[TopicScore]` (`TypedJson`).
- **Routes (`backend/app/routers/mock_exams.py`):**
  - `POST /courses/{course_id}/mock-exams/generate` -> `202 JobPublic` (requires confirmed template + `RequireAI`; `422` if unconfirmed/missing, `409` if already generating).
  - `GET /courses/{course_id}/mock-exams` -> `list[MockExamSummary]` (newest first; includes question count, duration, cap, warning count, attempt count, best capped score).
  - `GET /mock-exams/{exam_id}` -> `MockExamPublic` (includes questions with `PartPublic` - **keys, model solutions, rubrics stripped** - and resolved shared stimuli).
  - `DELETE /mock-exams/{exam_id}` -> `204`.
  - `POST /mock-exams/{exam_id}/attempts` -> `201 MockExamAttemptPublic` (creates `in_progress` attempt with server `started_at`).
  - `GET /mock-exams/{exam_id}/attempts` -> `list[MockExamAttemptSummary]`.
  - `GET /mock-exam-attempts/{attempt_id}` -> `MockExamAttemptDetail` (when `in_progress`: metadata + `started_at` + public exam; when `submitted`: full graded results with revealed keys, model solutions, rubrics, capped score, and `topic_scores`).
  - `POST /mock-exam-attempts/{attempt_id}/submit` -> accepts `dict[question_id, list[SubmitAnswer]]`, grades every question via `backend/app/grading.py` `grade()`, computes `earned_points`, `capped_points = min(earned_points, exam.cap_points)`, and `topic_scores`, transitions attempt to `submitted` (409 if already submitted), returns `MockExamAttemptDetail`.
  - `PATCH /mock-exam-attempts/{attempt_id}/rubric` -> accepts `question_id` + `rubric: list[RubricAnswer]` (or batch across questions), validates attempt is `submitted` (`409` if still `in_progress`), merges ticks with `with_ticks`, regrades that question via `grade()`, recomputes `earned_points`, `capped_points`, and `topic_scores`, returns `MockExamAttemptDetail`.
  - `POST /mock-exams/{exam_id}/questions/{question_id}/parts/{part_id}/save-to-practice` -> creates a new Practice `Question` row containing the question's prompt, the single chosen top-level part (including its sub-parts if any), only the stimuli referenced by that part (pulling from `shared_stimulus_from_id` if referenced), and preserving `grounding` rewatch links; returns `201 QuestionPublic`.

---

## 5. Stage 3.8b: Mock Exam Frontend (Night Studio RTL)

### 5.1 Routes and Navigation
- `/courses/:courseId/exams` -> `ExamsPage` (Template section + Mock Exam generator + Exam list & attempt history).
- `/courses/:courseId/exams/:examId/attempts/:attemptId` -> `MockExamAttemptPage` (switches cleanly between the Timed Runner when `status === "in_progress"` and the Results + Rubric Self-Grading view when `status === "submitted"`).

### 5.2 Exams Hub (`ExamsPage.tsx`)
- Top section: Confirmed Template summary card (duration, questions count, cap points, "ערוך תבנית" toggle to open the 3.7 `TemplateEditor`) + primary yellow CTA **"צור מבחן לדוגמה"**.
- Live SSE progress card while generating: shows exact question counter (`שאלה 2 מתוך 4`), current topic, verified/retried badges, and reconnects automatically on page reload via `GET /jobs?kind=generate_mock_exam`.
- Generated exams list: each card shows title, date, duration, question count, cap points, warning badge (if partial), past attempts summary (best score / resume in-progress attempt), **"התחל מבחן"** button, and delete button.

### 5.3 Timed Runner (`components/exams/ExamRunner.tsx`)
- **Sticky header bar:**
  - Soft countdown timer derived from `server_started_at + duration_minutes` (live 1s tick, warning accent under 15 min, calm non-locking "הזמן הסתיים - ניתן להמשיך ולהגיש" banner at `00:00`).
  - Question jump pills (`ש1`, `ש2`, `ש3`, `ש4`) showing answered state and active question.
  - Rules button (popover/drawer showing `exam.rules`) and primary **"הגש מבחן"** button.
- **Partial-exam warning banner:** shown cleanly at the top when `exam.warnings.length > 0`, listing any dropped parts or skipped questions in Hebrew.
- **Question view:**
  - Reuses 3.5 `StimulusView`, `PartCard`, `ChoiceInput`, `FinalInput` directly (zero duplicate graph/table/KaTeX rendering).
  - For shared-stimulus questions (e.g. Q2 reusing Q1's table/scenario), displays the shared stimuli clearly with a subtle label ("משותף משאלה 1").
  - For `choose_k` questions, displays an explicit badge (`ענה על 2 מתוך 3 סעיפים · נענו X`).
  - Rubric parts during the exam show a calm note ("סעיף הוכחה/כתיבה - פתור על דף ובדוק מול הפתרון לאחר ההגשה") so the student knows why there is no text box.
- **Draft auto-save:** saves typed/selected answers to `localStorage` under `kh.examDraft.<attemptId>` on every change, restores on reload, and deletes on successful submit.
- **Submit confirmation:** summarizes answered vs unanswered parts per question (respecting `choose_k`), then posts `/submit` and displays any `GradingErrorCode` inline under the exact failing part (same 422 mapping as 3.5).

### 5.4 Results and Rubric Self-Grading (`components/exams/ExamResults.tsx`)
- **Score hero:** large Night Studio numeral showing `capped_points / cap_points` (plus raw `earned_points` note when above cap), elapsed time, and count of ungraded rubric parts remaining (`נותרו X סעיפי מחוון לסימון`).
- **Topic breakdown:** clean list/bars showing earned vs max points per topic across the exam.
- **Per-question accordion/cards:**
  - Shows every part's grade badge (correct, wrong, not counted under `choose_k`, awaiting rubric), revealed key, explanation, and for `rubric` parts: collapsible model solution + `RubricCheck` checkboxes that call `PATCH /rubric` and immediately update the score hero and topic breakdown.
  - **Rewatch link:** every grounded part renders `▶ MM:SS` linking to `/courses/:courseId/lectures/:lectureId?seg=<segment_index>`.
  - **Save to Practice:** every top-level part has a **"שמור לתרגול"** button calling `POST .../save-to-practice`, flipping to a `"נשמר לתרגול"` badge with a direct link to `/courses/:courseId/practice`.

---

## 6. Verification, Break-It Checks, and Worker Plan

### Break-It Checks (added to README guard table)
- **3.7:**
  1. Remove `confirmed` check or `solver_kind`/`final_format` mismatch validator -> test fails.
  2. Remove `on_commit` lease fencing on `extract_template` -> lost-lease test saves orphan template and fails.
  3. Remove `exam_year`/`exam_term` ordering -> recency-weight test picks wrong primary exam and fails.
- **3.8a:**
  1. Mutate a solver-backed `final_key` -> solver verification test catches mismatch and triggers retry.
  2. Allow `tie_broken == True` through -> uniqueness guard test fails.
  3. Disable no-copy overlap check -> verbatim past-exam copy test fails.
  4. Strip key redaction on `GET /mock-exams/{id}` -> public schema test leaks `final_key`/`model_solution` and fails.
  5. Remove `ceil(n/2)` threshold or partial-save recalculation -> partial-exam test fails.
- **3.8b:**
  1. Remove `localStorage` draft restore -> reload-persistence Vitest/Playwright test fails.
  2. Remove `dirOf()` on exam/topic text -> RTL review/check fails.

### Quality Gates per Stage
- Every PR passes `./scripts/check_all.sh` (backend pytest + ruff, ai-service pytest + ruff, contracts, frontend Vitest + Biome + tsc + build + OpenAPI/generated drift, em-dash check, file length check, doc-refs check, suppression budget <= 10).
- Stages touching `frontend/` (3.7 and 3.8b) also pass `./scripts/check_all.sh e2e` and a real browser visual audit at desktop (1440px) and phone (390px) widths.

### Recommended Parallel Orca Worker Split (Claude Opus 5.5)
- **Stage 3.7 (PR #1: `ex3/3.7-exam-templates`):**
  - *Wave 1 (sequential, fast):* Worker A writes `contracts/kitzur_contracts/templates.py` + `0004_exam_templates.py` + Material recency/image_count + `ExamTemplate` models/routes + OpenAPI export.
  - *Wave 2 (parallel):*
    - Worker B: `ai-service` `/templates/extract` agent + offline `FunctionModel` + backend `extract_template` pipeline + synthetic `"Algorithms 1 (demo)"` seed data + backend/AI tests.
    - Worker C: Frontend `ExamsPage`, `TemplateEditor`, `CourseSidebar` (`exams` section), `MaterialsPage` recency/image notice, Desk `nextStep`, i18n `he.ts`, Vitest + Playwright e2e.
  - *Wave 3:* Combine, run `scripts/check_all.sh` + `e2e` + browser check (desktop & phone).
- **Stage 3.8a (PR #2: `ex3/3.8a-mock-exam-backend`):**
  - *Wave 1:* Contracts (`solver_inputs.py`, `mock_exams.py`) + `exam_solvers.py` (stimulus builders + 3.6 solver dispatch + tie rejection) + tests.
  - *Wave 2 (parallel):*
    - Worker A: `ai-service` `/exams/generate-question` & `/exams/solve-parts` + offline `FunctionModel`s + AI tests.
    - Worker B: `0005_mock_exams.py` + `MockExam`/`MockExamQuestion`/`MockExamAttempt` models + grading/save-to-practice routes + `generate_mock_exam` pipeline + tests + OpenAPI export.
  - *Wave 3:* Combine, run full `scripts/check_all.sh` (including live-style offline pipeline test against seeded Algorithms 1 course).
- **Stage 3.8b (PR #3: `ex3/3.8b-mock-exam-frontend`):**
  - Frontend-only PR on top of 3.8a: `npm run gen:api`, hooks (`useMockExams`, `useMockExamAttempt`), `ExamsPage` mock-exam hub + SSE progress, `MockExamAttemptPage` (`ExamRunner` + `ExamResults`), i18n `he.ts`, Vitest + MSW tests, Playwright e2e full exam flow on seeded Algorithms 1 course, desktop & phone browser audit.
