"""Migration 0008: lecture grounding columns on ``task``, from an EX1 database."""

from pathlib import Path

from sqlalchemy import inspect

from app.migrate import upgrade_database
from tests.migration_helpers import (
    LECTURE_TASK_ROW,
    add_rows,
    assert_ex1_rows_kept,
    columns_of,
    current_revision,
    ex1_engine,
    head_revision,
    migrate_to,
    record_revision,
    rows_of,
)

NEW_COLUMNS = {"lecture_id", "segment_index", "start_sec", "quote"}
GROUNDING = "SELECT id, lecture_id, segment_index, start_sec, quote FROM task ORDER BY id"
UNGROUNDED_TASK = (1, None, None, None, None)


def test_0008_from_ex1_preserves_tasks_sets_null_on_lecture_delete_and_downgrades(
    tmp_path: Path,
) -> None:
    """EX1 reaches 0008, sets lecture_id NULL on lecture delete, and downgrades cleanly."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0007")
        assert not NEW_COLUMNS & columns_of(engine, "task")

        migrate_to(engine, "0008")
        assert columns_of(engine, "task") >= NEW_COLUMNS
        assert "ix_task_lecture_id" in {i["name"] for i in inspect(engine).get_indexes("task")}
        assert rows_of(engine, GROUNDING) == [UNGROUNDED_TASK]
        assert_ex1_rows_kept(engine)

        add_rows(engine, LECTURE_TASK_ROW)
        assert rows_of(engine, GROUNDING) == [UNGROUNDED_TASK, (2, 1, 3, 120.0, "הגשה")]

        migrate_to(engine, "0007", down=True)
        assert not NEW_COLUMNS & columns_of(engine, "task")
        assert rows_of(engine, "SELECT id, title FROM task ORDER BY id") == [(1, "EX1"), (2, "HW2")]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        assert rows_of(engine, GROUNDING) == [UNGROUNDED_TASK, (2, None, None, None, None)]
        assert_ex1_rows_kept(engine)

        add_rows(
            engine,
            "UPDATE task SET lecture_id = 1, quote = 'הגשה' WHERE id = 2",
            "DELETE FROM lecture WHERE id = 1",
        )
        assert rows_of(engine, GROUNDING) == [UNGROUNDED_TASK, (2, None, None, None, "הגשה")]


def test_0008_is_a_no_op_on_tables_create_all_already_made(tmp_path: Path) -> None:
    """A database that has the 0008 columns while recorded at 0007 keeps every task."""
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0008")
        add_rows(engine, LECTURE_TASK_ROW)
        record_revision(engine, "0007")

        migrate_to(engine, "0008")
        assert current_revision(engine) == "0008"
        assert rows_of(engine, GROUNDING) == [UNGROUNDED_TASK, (2, 1, 3, 120.0, "הגשה")]
        assert_ex1_rows_kept(engine)
