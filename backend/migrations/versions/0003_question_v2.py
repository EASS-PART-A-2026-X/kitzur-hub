"""Question model v2: stimuli and parts on questions, per-part answers and results on attempts.

A multiple choice question becomes one ``choice`` part; a flashcard becomes one ``rubric`` part
whose model solution is the card's answer and whose single rubric item is worth its one point.
Every attempt gets its answer and graded result in the new shape. A row of any other shape
stops the upgrade with its table and id, so it is fixed by hand instead of reaching the API.

Developer note: plain columns are added and dropped with SQLite's own ``ALTER TABLE``. The
self-referencing ``shared_stimulus_from_id`` needs a table-level foreign key (an inline one is
reflected without its ``ON DELETE``), so ``question`` is copied once by a batch operation. The
copy drops the old table, and with foreign keys on SQLite deletes its rows first, which would
cascade into ``attempt``; ``attempt`` rows are therefore kept aside and put back.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-14
"""

import json
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Frozen copies: migrations never import app code, so later app edits cannot change them.
MCQ = "MCQ"
FLASHCARD = "FLASHCARD"
MCQ_OPTIONS = 4
PART_ID = "1"
PART_LABEL = "א"
RUBRIC_ITEM_ID = "1"
RUBRIC_ITEM_TEXT = "התשובה שלי תואמת את תשובת המודל"
ONE_POINT = 1.0
CHOICE = "choice"
RUBRIC = "rubric"

NEW_QUESTION_COLUMNS = {
    "topic": "VARCHAR(80)",
    "points": "FLOAT NOT NULL DEFAULT 1.0",
    "choose_k": "INTEGER",
    "stimuli": "JSON NOT NULL DEFAULT '[]'",
    "parts": "JSON NOT NULL DEFAULT '[]'",
}
SHARED = "shared_stimulus_from_id"
SHARED_FK = "fk_question_shared_stimulus_from_id_question"
OLD_QUESTION_COLUMNS = {
    "type": "VARCHAR(9) NOT NULL DEFAULT 'MCQ'",
    "options": "JSON NOT NULL DEFAULT '[]'",
    "correct_index": "INTEGER",
    "answer": "VARCHAR(1500)",
    "explanation": "VARCHAR(1500)",
}
NEW_ATTEMPT_COLUMNS = {
    "earned_points": "FLOAT NOT NULL DEFAULT 0",
    "max_points": "FLOAT NOT NULL DEFAULT 1.0",
    "answers": "JSON NOT NULL DEFAULT '[]'",
    "part_results": "JSON NOT NULL DEFAULT '[]'",
}
OLD_ATTEMPT_COLUMNS = {"chosen_index": "INTEGER"}


def _columns(table: str) -> set[str]:
    """Return the column names a table has now."""
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}


def _add(table: str, columns: dict[str, str]) -> None:
    """Add the columns a table does not have yet (a database made by ``create_all`` may)."""
    present = _columns(table)
    for name, ddl in columns.items():
        if name not in present:
            op.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")


def _drop(table: str, columns: dict[str, str]) -> None:
    """Drop the columns a table still has."""
    present = _columns(table)
    for name in columns:
        if name in present:
            op.execute(f"ALTER TABLE {table} DROP COLUMN {name}")


@contextmanager
def _attempts_kept() -> Iterator[None]:
    """Keep ``attempt`` rows aside while ``question`` is copied, then put them back."""
    op.execute("CREATE TEMP TABLE attempt_backup AS SELECT * FROM attempt")
    yield
    op.execute("DELETE FROM attempt")
    op.execute("INSERT INTO attempt SELECT * FROM attempt_backup")
    op.execute("DROP TABLE attempt_backup")


def _part(row: Any) -> dict[str, Any]:
    """Build the one part of an old question, checking the row has the shape of its type.

    Raises:
        RuntimeError: The row is neither a well-formed multiple choice nor a flashcard.
    """
    # A JSON null in the column reads as no options, so the row is judged by its shape below.
    options = json.loads(row.options or "null") or []
    base = {"id": PART_ID, "label": PART_LABEL, "points": ONE_POINT}
    if row.explanation:
        base["explanation"] = row.explanation
    if (
        row.type == MCQ
        and len(options) == MCQ_OPTIONS
        and all(isinstance(option, str) and option.strip() for option in options)
        and len(set(options)) == MCQ_OPTIONS
        and isinstance(row.correct_index, int)
        and 0 <= row.correct_index < MCQ_OPTIONS
    ):
        return {
            **base,
            "answer_type": CHOICE,
            "options": options,
            "correct_index": row.correct_index,
        }
    if row.type == FLASHCARD and not options and row.correct_index is None and row.answer:
        rubric = [{"id": RUBRIC_ITEM_ID, "text": RUBRIC_ITEM_TEXT, "points": ONE_POINT}]
        return {**base, "answer_type": RUBRIC, "model_solution": row.answer, "rubric": rubric}
    raise RuntimeError(f"question {row.id}: cannot convert {tuple(row)!r}")


def _attempt(row: Any, part: dict[str, Any]) -> dict[str, Any]:
    """Build an old attempt's answer and result in the new shape.

    Raises:
        RuntimeError: A multiple choice attempt has no valid index, or a flashcard one has one.
    """
    correct = bool(row.correct)
    result = {
        "part_id": PART_ID,
        "answer_type": part["answer_type"],
        "answered": True,
        "counted": True,
        "correct": correct,
        "earned": ONE_POINT if correct else 0.0,
        "points": ONE_POINT,
        "correct_index": part.get("correct_index"),
        "final_key": None,
        "explanation": part.get("explanation"),
        "model_solution": part.get("model_solution"),
        "rubric": part.get("rubric", []),
        "ticked": [],
    }
    index = row.chosen_index
    if part["answer_type"] == CHOICE and isinstance(index, int) and 0 <= index < MCQ_OPTIONS:
        answer = {"answer_type": CHOICE, "part_id": PART_ID, "chosen_index": index}
        return {"answers": [answer], "part_results": [result]}
    if part["answer_type"] == RUBRIC and row.chosen_index is None:
        ticked = [RUBRIC_ITEM_ID] if correct else []
        answer = {"answer_type": RUBRIC, "part_id": PART_ID, "ticked": ticked}
        return {"answers": [answer], "part_results": [{**result, "ticked": ticked}]}
    raise RuntimeError(f"attempt {row.id}: cannot convert {tuple(row)!r}")


def _dump(value: Any) -> str:
    """Write JSON the way the app's JSON columns do."""
    return json.dumps(value, ensure_ascii=False)


def _convert_rows() -> None:
    """Rewrite every old question and attempt row into the new columns."""
    bind = op.get_bind()
    parts: dict[int, dict[str, Any]] = {}
    questions = bind.execute(
        sa.text("SELECT id, type, options, correct_index, answer, explanation FROM question")
    ).all()
    for row in questions:
        parts[row.id] = _part(row)
        bind.execute(
            sa.text("UPDATE question SET parts = :parts, points = :points WHERE id = :id"),
            {"parts": _dump([parts[row.id]]), "points": ONE_POINT, "id": row.id},
        )
    attempts = bind.execute(
        sa.text("SELECT id, question_id, correct, chosen_index FROM attempt")
    ).all()
    for row in attempts:
        shape = _attempt(row, parts[row.question_id])
        bind.execute(
            sa.text(
                "UPDATE attempt SET answers = :answers, part_results = :results,"
                " earned_points = :earned, max_points = :max WHERE id = :id"
            ),
            {
                "answers": _dump(shape["answers"]),
                "results": _dump(shape["part_results"]),
                "earned": shape["part_results"][0]["earned"],
                "max": ONE_POINT,
                "id": row.id,
            },
        )


def upgrade() -> None:
    """Move questions and attempts to the v2 shape."""
    convert = "type" in _columns("question")
    _add("question", NEW_QUESTION_COLUMNS)
    _add("attempt", NEW_ATTEMPT_COLUMNS)
    if convert:
        _convert_rows()
    _drop("question", OLD_QUESTION_COLUMNS)
    _drop("attempt", OLD_ATTEMPT_COLUMNS)
    if SHARED not in _columns("question"):
        with _attempts_kept(), op.batch_alter_table("question", recreate="always") as batch:
            batch.add_column(sa.Column(SHARED, sa.Integer(), nullable=True))
            batch.create_foreign_key(SHARED_FK, "question", [SHARED], ["id"], ondelete="SET NULL")


def _restorable(row: Any, parts: list[dict[str, Any]]) -> bool:
    """Whether the old model holds a question without losing anything.

    Only one plain choice part, or one rubric part with a single item, worth one point, with no
    stimuli, topic, ``choose_k``, shared stimuli or grounding, fits a multiple choice question
    or a flashcard.
    """
    if len(parts) != 1 or json.loads(row.stimuli) or row.topic or row.choose_k:
        return False
    part = parts[0]
    return (
        row.shared_stimulus_from_id is None
        and row.points == ONE_POINT
        and part["answer_type"] in {CHOICE, RUBRIC}
        and not part.get("sub_parts")
        and not part.get("stimulus_refs")
        and not part.get("grounding")
        and len(part.get("rubric", [])) <= 1
    )


def _restore_rows() -> None:
    """Write the old columns back from one-part questions and their attempts.

    Raises:
        RuntimeError: A question holds something the old model would lose (see ``_restorable``).
    """
    bind = op.get_bind()
    kinds: dict[int, str] = {}
    query = (
        "SELECT id, parts, stimuli, topic, choose_k, points, shared_stimulus_from_id FROM question"
    )
    for row in bind.execute(sa.text(query)).all():
        stored = json.loads(row.parts)
        if not _restorable(row, stored):
            raise RuntimeError(f"question {row.id}: cannot restore {row.parts}")
        part = stored[0]
        kinds[row.id] = part["answer_type"]
        is_choice = part["answer_type"] == CHOICE
        bind.execute(
            sa.text(
                "UPDATE question SET type = :type, options = :options, correct_index = :index,"
                " answer = :answer, explanation = :explanation WHERE id = :id"
            ),
            {
                "type": MCQ if is_choice else FLASHCARD,
                "options": _dump(part.get("options", []) if is_choice else []),
                "index": part.get("correct_index"),
                "answer": None if is_choice else part.get("model_solution"),
                "explanation": part.get("explanation"),
                "id": row.id,
            },
        )
    for row in bind.execute(sa.text("SELECT id, question_id, answers FROM attempt")).all():
        answers = json.loads(row.answers)
        index = answers[0].get("chosen_index") if answers else None
        if kinds[row.question_id] != CHOICE:
            index = None
        bind.execute(
            sa.text("UPDATE attempt SET chosen_index = :index WHERE id = :id"),
            {"index": index, "id": row.id},
        )


def downgrade() -> None:
    """Move one-part questions and their attempts back to the old shape."""
    _add("question", OLD_QUESTION_COLUMNS)
    _add("attempt", OLD_ATTEMPT_COLUMNS)
    _restore_rows()
    with _attempts_kept(), op.batch_alter_table("question", recreate="always") as batch:
        batch.drop_constraint(SHARED_FK, type_="foreignkey")
        batch.drop_column(SHARED)
    _drop("question", NEW_QUESTION_COLUMNS)
    _drop("attempt", NEW_ATTEMPT_COLUMNS)
