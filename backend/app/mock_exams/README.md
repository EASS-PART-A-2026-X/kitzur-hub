# Mock Exams (`app/mock_exams/`)

Pure helpers that keep generated mock exams mathematically accurate, grade attempts on the server, and copy parts into Practice.

## Where things live

- `stimuli.py`: draws student-visible `TableStimulus`, `GraphStimulus`, and `StringStimulus` deterministically from a structured `SolverInput`, so what the student sees always matches what the solver solved.
- `keys.py`: runs the Stage 3.6 solvers (`app/solvers/`) for every `SolverKind`, rejects ties and bridge edges, and compares proposed AI keys against canonical solver keys (`keys_agree`, never trusting an AI-supplied tolerance).
- `solvers.py`: ties `stimuli.py` and `keys.py` together (`verify_and_build_stimuli`), replacing AI keys with solver keys and rejecting unused or unshown bundles.
- `grading.py`: grades a full mock exam attempt by reusing `app/grading.py` per question, capping total points at `cap_points`, aggregating `topic_scores`, and telling whether rubric parts still wait for ticks (`is_fully_graded`).
- `practice.py`: copies one top-level mock exam part into a Practice `Question` that stands on its own (the text of the questions it builds on, the data the part needs, valid lecture grounding), and finds the copy an earlier save made.
- `choice_rule.py`: removes the "answer two of the three parts" clause from a `choose_k` question's text, since a practice copy holds one part.
- `visibility.py`: resolves the stimuli a question shares, through every question it builds on, and hides lecture quotes until the attempt is submitted.
