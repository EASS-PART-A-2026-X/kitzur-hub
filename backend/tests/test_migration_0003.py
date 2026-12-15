"""Migration 0003: old multiple choice and flashcard rows, and their attempts, become v2 rows."""

import json
import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import make_engine
from app.main import create_app
from app.migrate import alembic_config, upgrade_database

PRE_R1 = Path(__file__).parent / "fixtures" / "pre_r1.sql"
OPTIONS = ["200", "201", "204", "404"]
ROWS = [
    "INSERT INTO question (type, prompt, id, course_id, lecture_id, options, correct_index,"
    " answer, explanation, source_quote) VALUES ('MCQ', 'DELETE returns?', 1, 1, 1,"
    f" '{json.dumps(OPTIONS)}', 2, NULL, 'No content', 'we return 204')",
    "INSERT INTO question (type, prompt, id, course_id, lecture_id, options, correct_index,"
    " answer, explanation, source_quote) VALUES ('FLASHCARD', 'What is PARD?', 2, 1, NULL,"
    " '[]', NULL, 'Problem, Actions, Result, Desired', NULL, NULL)",
    "INSERT INTO attempt VALUES (1, 1, 0, 0, '2026-12-01 10:00:00.000000')",
    "INSERT INTO attempt VALUES (2, 1, 1, 2, '2026-12-01 10:01:00.000000')",
    "INSERT INTO attempt VALUES (3, 2, 1, NULL, '2026-12-01 10:02:00.000000')",
]
POST_R1_COURSE = "INSERT INTO course (name, code, semester, id) VALUES ('EASS', 'E', '2027A', 1)"


def write_rows(path: Path, statements: list[str]) -> None:
    """Run SQL statements against a SQLite file and close it."""
    with sqlite3.connect(path) as con:
        for statement in statements:
            con.execute(statement)
    con.close()


def pre_r1(path: Path, rows: list[str]) -> str:
    """A database written before R1 (and so before Alembic), holding the given rows."""
    with sqlite3.connect(path) as con:
        con.executescript(PRE_R1.read_text(encoding="utf-8"))
    con.close()
    write_rows(path, rows)
    return f"sqlite:///{path}"


def post_r1(path: Path, rows: list[str]) -> str:
    """A database at revision 0002 (after R1, before 3.5), holding the given rows."""
    url = f"sqlite:///{path}"
    engine = make_engine(url)
    config = alembic_config()
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "0002")
    engine.dispose()
    no_lecture = [row.replace("1, 1, 1,", "1, 1, NULL,") for row in rows]
    write_rows(path, [POST_R1_COURSE, *no_lecture])
    return url


@pytest.fixture(params=[pre_r1, post_r1], ids=["pre_r1", "post_r1"])
def upgraded(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[TestClient]:
    """An app started on an old database with questions and attempts, upgraded at startup."""
    url = request.param(tmp_path / "old.db", ROWS)
    with TestClient(create_app(url, seed_demo=False, start_workers=False)) as client:
        yield client


def test_mcq_becomes_one_choice_part(upgraded: TestClient) -> None:
    """Options, key, explanation and quote survive as one choice part worth one point."""
    question = upgraded.get("/questions/1").json()
    assert (question["prompt"], question["points"], question["stimuli"]) == (
        "DELETE returns?",
        1.0,
        [],
    )
    assert question["source_quote"] == "we return 204"
    [part] = question["parts"]
    assert (part["answer_type"], part["options"], part["correct_index"]) == ("choice", OPTIONS, 2)
    assert part["explanation"] == "No content"


def test_flashcard_becomes_one_rubric_part(upgraded: TestClient) -> None:
    """The card's answer is the model solution; one rubric item carries its one point."""
    [part] = upgraded.get("/questions/2").json()["parts"]
    assert (part["answer_type"], part["model_solution"]) == (
        "rubric",
        "Problem, Actions, Result, Desired",
    )
    assert [item["points"] for item in part["rubric"]] == [1.0]


def test_attempts_keep_history(upgraded: TestClient) -> None:
    """Old attempts keep counting in the summary, and new attempts grade the migrated parts."""
    summary = upgraded.get("/courses/1/practice/summary").json()
    assert (summary["attempts"], summary["correct_attempts"], summary["questions"]) == (3, 2, 2)
    right = {"answers": [{"answer_type": "choice", "part_id": "1", "chosen_index": 2}]}
    result = upgraded.post("/questions/1/attempts", json=right).json()
    assert (result["correct"], result["earned_points"], result["max_points"]) == (True, 1.0, 1.0)


def test_practice_serves_migrated_rows(upgraded: TestClient) -> None:
    """Migrated questions are served without keys."""
    questions = upgraded.get("/courses/1/practice").json()
    assert len(questions) == 2
    assert all("correct_index" not in part for q in questions for part in q["parts"])


def test_old_attempt_rows_read_as_typed_answers(tmp_path: Path) -> None:
    """A flashcard attempt marked right ticks the one rubric item; a wrong pick keeps its index."""
    url = pre_r1(tmp_path / "old.db", ROWS)
    engine = make_engine(url)
    upgrade_database(engine)
    with engine.connect() as connection:
        rows = connection.execute(text("SELECT id, answers FROM attempt ORDER BY id")).all()
    engine.dispose()
    answers = {row_id: json.loads(raw)[0] for row_id, raw in rows}
    assert answers[1]["chosen_index"] == 0
    assert answers[3] == {"answer_type": "rubric", "part_id": "1", "ticked": ["1"]}


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("'MCQ'", "'ESSAY'"),
        (", 2, NULL, 'No content'", ", 7, NULL, 'No content'"),
        (json.dumps(OPTIONS), "null"),
    ],
)
def test_unknown_shape_fails_with_row_id(tmp_path: Path, old: str, new: str) -> None:
    """A question the migration cannot convert stops the upgrade and names the row."""
    rows = [ROWS[0].replace(old, new, 1), *ROWS[1:]]
    engine = make_engine(pre_r1(tmp_path / "bad.db", rows))
    with pytest.raises(RuntimeError, match=r"question 1\b"):
        upgrade_database(engine)
    engine.dispose()


def test_downgrade_restores_old_rows(tmp_path: Path) -> None:
    """Downgrading to 0002 writes the old columns back and keeps every attempt."""
    engine = make_engine(pre_r1(tmp_path / "old.db", ROWS))
    upgrade_database(engine)
    config = alembic_config()
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.downgrade(config, "0002")
    with engine.connect() as connection:
        questions = connection.execute(
            text("SELECT type, correct_index, answer FROM question ORDER BY id")
        ).all()
        chosen = connection.execute(text("SELECT chosen_index FROM attempt ORDER BY id")).all()
    engine.dispose()
    assert [tuple(row) for row in questions] == [
        ("MCQ", 2, None),
        ("FLASHCARD", None, "Problem, Actions, Result, Desired"),
    ]
    assert [row[0] for row in chosen] == [0, 2, None]


@pytest.mark.parametrize(
    "change",
    [
        "topic = 'Graphs'",
        "points = 2.0",
        "choose_k = 1",
        """stimuli = '[{"kind": "text", "id": "t", "title": "T", "body": "b"}]'""",
        "parts = json_set(parts, '$[0].grounding', json('{\"timestamp\": \"1:00\"}'))",
    ],
)
def test_downgrade_stops_before_losing_data(tmp_path: Path, change: str) -> None:
    """A question the old columns cannot hold stops the downgrade and names the row."""
    engine = make_engine(pre_r1(tmp_path / "old.db", ROWS))
    upgrade_database(engine)
    with engine.begin() as connection:
        connection.execute(text(f"UPDATE question SET {change} WHERE id = 1"))
    config = alembic_config()
    with pytest.raises(RuntimeError, match=r"question 1\b"), engine.begin() as connection:
        config.attributes["connection"] = connection
        command.downgrade(config, "0002")
    engine.dispose()
