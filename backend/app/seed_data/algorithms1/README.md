# Algorithms 1 Demo Seed (`app/seed_data/algorithms1/`)

A whole Hebrew semester seeded by `app/seed.py` as `"אלגוריתמים 1"` (`ALG-101`), so every machine that runs the app offline shows the same full course with zero setup.

## Files

- `alg-lecture-01.transcript.md` to `alg-lecture-12.transcript.md`: the 12 real lectures, anonymized with `backend/scripts/anonymize_transcript.py`. `[שם]` marks a removed name. Passages that are not teaching were then cut or reworded by hand, and the dates and lengths in the headers are demo values.
- `alg-2026-sem-b-moed-a.txt`: synthetic past exam matching the real course structure (4 questions, shared Q1/Q2 scenario, choose 2 of 3 on Q3 and Q4, 105 points capped at 100). Its text is written for this demo.
- `alg-template.json`: pre-confirmed `ExamTemplateSpec` matching that exam (drift-tested against `ai-service/app/offline_template.json` by `tests/test_seed_algorithms.py`).
- `alg-mock-exam.json`: one finished mock exam with a student's answers. The app's mock exam pipeline built and verified it; `app/seed_exam.py` inserts it and grades it with the normal grading code.

## Summaries, exam hints and practice cards

The seed holds none. An Analyze click runs the normal job, and the offline AI service answers it from `ai-service/app/recordings/`, whose files are named by the exact request. Changing a course name, a lecture title or a transcript therefore needs new recordings: `tests/test_demo_recordings.py` fails, and `scripts/demo_content/record.sh` says which answers are missing.
