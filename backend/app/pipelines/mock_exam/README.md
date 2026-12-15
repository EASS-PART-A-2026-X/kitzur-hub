# Mock Exam Pipeline (`app/pipelines/mock_exam/`)

Background job (`JobKind.GENERATE_MOCK_EXAM`) that turns a course's confirmed `ExamTemplate` into a verified `MockExam`, one question at a time.

## How it runs

1. `pipeline.py`: loads the confirmed template and past exams, emits `exam_plan_built`, runs each question in template order (shared parent before dependent), enforces the `ceil(n/2)` survival threshold, and returns the `on_commit` saver.
2. `question.py`: writes one question with up to 2 retries. For each attempt it retrieves FTS5 lecture excerpts, calls the AI, runs all 5 checks, and feeds the exact failure reason into the next attempt's `retry_feedback`.
3. `ai.py`: streams `POST /exams/generate-question` and `POST /exams/solve-parts` through `app/pipelines/ai_stream.py`, forwarding the last `ValidatorRetry` reason when output validation fails.
4. `checks.py`: checks template structure (part IDs, types, points, 3-5 rubric items), verbatim lecture quotes (`kitzur_contracts.quotes`), and 5-gram no-copy overlap against past exams.
5. `double_solve.py`: asks the AI to independently solve non-solver `choice`/`final` parts without seeing the keys; on a last-attempt mismatch, drops only the mismatched parts if the question stays valid.
6. `assembly.py`: recalculates `total_points` and `cap_points` (recording `ExamWarning`s) and saves `MockExam` + `MockExamQuestion` rows atomically inside the completing job transaction.
