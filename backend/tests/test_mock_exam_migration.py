"""Migration 0005: mock exam tables and ``job.kind`` as text, with job history kept."""

from pathlib import Path

from sqlalchemy import Connection, inspect, text

from app.migrate import upgrade_database
from app.models.job import JobKind
from tests.migration_helpers import (
    EVENT_ROW,
    JOB_ROW,
    assert_ex1_rows_kept,
    current_revision,
    ex1_engine,
    head_revision,
    migrate_to,
)

MOCK_EXAM_TABLES = {"mockexam", "mockexamquestion", "mockexamattempt"}
# Kinds added after 0004: its enum has no name for them, so the downgrade drops their jobs.
LATER_KINDS = (JobKind.GENERATE_MOCK_EXAM, JobKind.ANALYZE_LECTURE, JobKind.GENERATE_PRACTICE)
AT = "2026-12-01 10:00:00"
EXAM_ROW = (
    "INSERT INTO mockexam (id, course_id, template_id, title, duration_minutes, total_points,"
    " cap_points, rules, warnings, created_at)"
    f" VALUES (1, 1, NULL, 'Exam', 120, 20, 20, '[]', '[]', '{AT}')"
)
QUESTION_ROW = (
    "INSERT INTO mockexamquestion (id, mock_exam_id, position, template_question_id, prompt,"
    " topic, choose_k, shared_stimulus_from_id, points, stimuli, parts)"
    " VALUES (:id, 1, :id, :template_id, 'Q', 'T', NULL, :parent, 10, '[]', '[]')"
)
ATTEMPT_ROW = (
    "INSERT INTO mockexamattempt (id, mock_exam_id, status, started_at, answers,"
    f" question_results, max_points, topic_scores) VALUES (1, 1, 'IN_PROGRESS', '{AT}',"
    " '{}', '[]', 20, '[]')"
)


def _kinds(conn: Connection) -> list[str]:
    """Return every stored job kind in id order."""
    return conn.execute(text("SELECT kind FROM job ORDER BY id")).scalars().all()


def _add_mock_exam(conn: Connection) -> None:
    """Insert an exam, a question sharing another's stimuli, and an attempt."""
    conn.execute(text(EXAM_ROW))
    conn.execute(text(QUESTION_ROW), {"id": 1, "template_id": "q1", "parent": None})
    conn.execute(text(QUESTION_ROW), {"id": 2, "template_id": "q2", "parent": 1})
    conn.execute(text(ATTEMPT_ROW))


def test_0005_upgrade_keeps_jobs_and_downgrade_is_clean(tmp_path: Path) -> None:
    """0005 adds the tables and stores kinds as values without losing events; downgrade undoes it.

    The downgrade runs with a saved exam, a question that shares a parent's stimuli and an
    attempt, so dropping the tables must work with rows and the self-reference in place.
    """
    with ex1_engine(tmp_path) as engine:
        migrate_to(engine, "0004")
        with engine.begin() as conn:
            conn.execute(text(JOB_ROW), {"id": 1, "kind": "EXTRACT_TEMPLATE"})
            conn.execute(text(EVENT_ROW), {"job_id": 1})

        migrate_to(engine, "0005")
        assert set(inspect(engine).get_table_names()) >= MOCK_EXAM_TABLES
        with engine.begin() as conn:
            assert _kinds(conn) == [JobKind.EXTRACT_TEMPLATE]
            assert conn.execute(text("SELECT job_id FROM jobevent")).scalars().all() == [1]
            for job_id, kind in enumerate(LATER_KINDS, start=2):
                conn.execute(text(JOB_ROW), {"id": job_id, "kind": kind})
                conn.execute(text(EVENT_ROW), {"job_id": job_id})
            _add_mock_exam(conn)

        migrate_to(engine, "0004", down=True)
        assert not MOCK_EXAM_TABLES & set(inspect(engine).get_table_names())
        with engine.connect() as conn:
            assert _kinds(conn) == ["EXTRACT_TEMPLATE"]
            assert conn.execute(text("SELECT job_id FROM jobevent")).scalars().all() == [1]

        upgrade_database(engine)
        assert current_revision(engine) == head_revision()
        with engine.connect() as conn:
            assert _kinds(conn) == [JobKind.EXTRACT_TEMPLATE]
        assert_ex1_rows_kept(engine)
