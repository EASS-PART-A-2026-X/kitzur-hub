"""Migration 0002: a database written before R1 upgrades to English roles and typed payloads."""

import json
from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import make_engine
from app.job_payloads import AskLectureJobPublic, GeneralAnswerJobPublic
from app.main import create_app
from app.migrate import alembic_config, upgrade_database
from app.models.job import JobEventPublic
from tests.migration_helpers import PRE_R1_DUMP, load_dump

HEBREW = {"מרצה", "סטודנט/ית", "לא ידוע"}


def test_pre_r1_database_upgrades(tmp_path: Path) -> None:
    """After the upgrade, speakers are roles and every job and event reads as its typed shape."""
    url = load_dump(tmp_path / "old.db", PRE_R1_DUMP)
    with TestClient(create_app(url, seed_demo=False, start_workers=False)) as client:
        segments = client.get("/lectures/1").json()["segments"]
        assert [s["speaker"] for s in segments] == ["lecturer", "student", "unknown"]

        GeneralAnswerJobPublic.model_validate(client.get("/jobs/1").json())
        ask = AskLectureJobPublic.model_validate(client.get("/jobs/2").json())
        assert ask.result is not None and ask.result.citations[0].speaker == "lecturer"
        failed = AskLectureJobPublic.model_validate(client.get("/jobs/3").json())
        assert failed.result is None

        for job_id in (1, 2):
            stream = client.get(f"/jobs/{job_id}/events").text
            bodies = [
                line.removeprefix("data: ")
                for line in stream.splitlines()
                if line.startswith("data: ")
            ]
            assert bodies
            for body in bodies:
                JobEventPublic.model_validate_json(body)


def test_unknown_speaker_fails_with_row_id(tmp_path: Path) -> None:
    """A speaker the migration does not know stops the upgrade and names the row."""
    # The dump stores JSON with escaped Hebrew, as json.dumps writes it by default.
    url = load_dump(tmp_path / "bad.db", PRE_R1_DUMP, (json.dumps("לא ידוע"), json.dumps("אורח")))
    engine = make_engine(url)
    with pytest.raises(RuntimeError, match=r"lecture.*\b1\b"):
        upgrade_database(engine)
    engine.dispose()


def test_downgrade_restores_hebrew(tmp_path: Path) -> None:
    """Downgrading to the baseline writes the Hebrew labels back."""
    url = load_dump(tmp_path / "old.db", PRE_R1_DUMP)
    engine = make_engine(url)
    upgrade_database(engine)
    config = alembic_config()
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.downgrade(config, "0001")
    with engine.connect() as connection:
        raw = connection.execute(text("SELECT segments FROM lecture WHERE id = 1")).scalar_one()
    engine.dispose()
    assert {s["speaker"] for s in json.loads(raw)} == HEBREW
