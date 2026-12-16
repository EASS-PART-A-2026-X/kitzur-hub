# Algorithms 1 Demo Seed (`app/seed_data/algorithms1/`)

Fully synthetic Hebrew course data seeded by `app/seed.py` as `"אלגוריתמים 1 (דמו)"` (`ALG-101`) so graders and offline runs can try templates and mock exams with zero setup and no real course files.

## Files

- `alg-lecture-01.transcript.md`, `alg-lecture-02.transcript.md`, `alg-lecture-03.transcript.md`: three short synthetic Hebrew lecture transcripts (dynamic programming, graphs, Huffman/MST/KMP), indexed into FTS5 for search and grounding.
- `alg-2026-sem-b-moed-a.txt`: synthetic past exam matching the real course structure (4 questions, shared Q1/Q2 scenario, choose 2 of 3 on Q3 and Q4, 105 points capped at 100).
- `alg-template.json`: pre-confirmed `ExamTemplateSpec` matching `alg-2026-sem-b-moed-a.txt` (drift-tested against `ai-service/app/offline_template.json` by `tests/test_seed_algorithms.py`).
- `alg-lecture-01.analysis.json`: pre-made lecture analysis of Lecture 1 only (summary, 7 exam-hint radar hits, 3 practice cards), saved by `app/seed.py` through the pipeline's own quote checks, so the radar shows on a fresh database while Lectures 2 and 3 stay for a live Analyze run.
