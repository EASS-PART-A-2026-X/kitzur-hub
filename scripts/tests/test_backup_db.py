"""scripts/backup_db.sh against a stub ``docker``: a restore never loses the current database."""

import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "backup_db.sh"
STUB = Path(__file__).with_name("docker_stub.py")
SAVED = "Saved the current database to "
# Enough rows for a file of several pages, so cutting it in half loses some.
ROWS = 500
UP, DOWN = "up", "down"
# The restore's Docker commands in order, as ``docker_stub`` counts them.
LOCATE, CHECK, STOP, SAFETY_COPY, REPLACE = "run 1", "run 2", "stop 1", "run 3", "run 4"
DEFAULT_URL = "sqlite:////app/data/app.db"


def make_db(path: Path, name: str, revision: str | None = None) -> None:
    """Write a WAL database whose rows all say ``name``."""
    db = sqlite3.connect(path)
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("CREATE TABLE course (name TEXT)")
    db.executemany("INSERT INTO course VALUES (?)", [(name,)] * ROWS)
    if revision is not None:
        db.execute("CREATE TABLE alembic_version (version_num TEXT)")
        db.execute("INSERT INTO alembic_version VALUES (?)", (revision,))
    db.commit()
    db.close()


def read_name(path: Path) -> str:
    """Return what a database's rows say, checking that every row is there."""
    db = sqlite3.connect(path)
    try:
        [(name, count)] = db.execute("SELECT name, count(*) FROM course GROUP BY name").fetchall()
    finally:
        db.close()
    assert count == ROWS
    return name


class Stack:
    """A copy of the script in its own folder, with the stub Docker on its PATH."""

    def __init__(self, root: Path) -> None:
        """Lay out the script, the stub, a current database and a good backup file."""
        self.root, self.data = root, root / "volume"
        self.current, self.backup = self.data / "app.db", root / "good.db"
        self.state, self.log = root / "state", root / "log"
        for folder in ("scripts", "bin", "volume"):
            (root / folder).mkdir()
        shutil.copy(SCRIPT, root / "scripts")
        docker = root / "bin" / "docker"
        docker.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{STUB}" "$@"\n')
        docker.chmod(0o755)
        self.state.write_text(UP)
        make_db(self.current, "current")
        make_db(self.backup, "backup", revision="0001")

    def restore(
        self, file: Path, fail: str = "", url: str = DEFAULT_URL
    ) -> subprocess.CompletedProcess[str]:
        """Run the restore of ``file`` without the question.

        Args:
            file: The backup to restore.
            fail: The Compose command the stub makes fail.
            url: The containers' ``DATABASE_URL``.
        """
        return self.run("restore", str(file), fail=fail, url=url)

    def run(
        self, *args: str, fail: str = "", url: str = DEFAULT_URL
    ) -> subprocess.CompletedProcess[str]:
        """Run the script with ``args`` against the stub Docker."""
        env = {
            **os.environ,
            "PATH": f"{self.root / 'bin'}:{os.environ['PATH']}",
            "ASSUME_YES": "1",
            "STUB_DATA": str(self.data),
            "STUB_BACKEND": str(ROOT / "backend"),
            "STUB_STATE": str(self.state),
            "STUB_LOG": str(self.log),
            "STUB_FAIL": fail,
            "DATABASE_URL": url,
        }
        return subprocess.run(
            ["bash", str(self.root / "scripts" / "backup_db.sh"), *args],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def safety_copy(self, done: subprocess.CompletedProcess[str]) -> Path:
        """Return the safety copy the restore named."""
        [line] = [line for line in done.stdout.splitlines() if line.startswith(SAVED)]
        return self.root / line.removeprefix(SAVED)

    def leftovers(self) -> list[str]:
        """Return the files on the volume besides the database and its WAL files."""
        own = {"app.db", "app.db-wal", "app.db-shm"}
        return [path.name for path in self.data.iterdir() if path.name not in own]


@pytest.fixture
def stack(tmp_path: Path) -> Stack:
    """Give one test its own script copy, volume and stub Docker."""
    return Stack(tmp_path)


@pytest.mark.parametrize("state", [UP, DOWN])
def test_restore_saves_the_current_database_first(stack: Stack, state: str) -> None:
    """With the backend up or down, the old data is in the named copy and the new data is live."""
    stack.state.write_text(state)

    done = stack.restore(stack.backup)

    assert done.returncode == 0, done.stderr
    assert read_name(stack.safety_copy(done)) == "current"
    assert read_name(stack.current) == "backup"
    assert stack.state.read_text() == UP
    assert stack.leftovers() == []


@pytest.mark.parametrize("state", [UP, DOWN])
@pytest.mark.parametrize("fail", [LOCATE, CHECK, STOP, SAFETY_COPY, REPLACE])
def test_restore_changes_nothing_when_docker_fails(stack: Stack, fail: str, state: str) -> None:
    """Whichever step fails, the database stays, the backend is up and a named copy exists."""
    stack.state.write_text(state)

    done = stack.restore(stack.backup, fail=fail)

    assert done.returncode != 0
    assert "Restored" not in done.stdout
    assert read_name(stack.current) == "current"
    assert stack.leftovers() == []
    assert stack.state.read_text() == (state if fail in {LOCATE, CHECK} else UP)
    if fail == REPLACE:
        assert read_name(stack.safety_copy(done)) == "current"
    else:
        assert SAVED not in done.stdout
        assert not list(stack.root.glob("backups/*"))


def test_restore_refuses_a_damaged_file_before_touching_anything(stack: Stack) -> None:
    """A cut backup still starts like a database; it is refused while the backend keeps running."""
    damaged = stack.root / "damaged.db"
    whole = stack.backup.read_bytes()
    damaged.write_bytes(whole[: len(whole) // 2])

    done = stack.restore(damaged)

    assert done.returncode != 0
    assert "damaged database" in done.stderr and f"nothing changed: {damaged}" in done.stderr
    assert read_name(stack.current) == "current"
    assert "stop" not in stack.log.read_text().split()
    assert stack.leftovers() == []


def test_restore_refuses_a_backup_from_a_newer_version(stack: Stack) -> None:
    """A schema revision this code does not know would stop the backend at startup."""
    newer = stack.root / "newer.db"
    make_db(newer, "newer", revision="9999")

    done = stack.restore(newer)

    assert done.returncode != 0
    assert "9999" in done.stderr
    assert read_name(stack.current) == "current"


def test_restore_keeps_the_bytes_of_a_damaged_current_database(stack: Stack) -> None:
    """A broken database is a reason to restore: its raw bytes are saved, then it is replaced."""
    whole = stack.current.read_bytes()
    broken = whole[: len(whole) // 2]
    stack.current.write_bytes(broken)
    wal = stack.data / "app.db-wal"
    wal.write_bytes(b"unsaved pages")
    stack.state.write_text(DOWN)

    done = stack.restore(stack.backup)

    assert done.returncode == 0, done.stderr
    copy = stack.safety_copy(done)
    assert copy.read_bytes() == broken
    assert copy.with_name(f"{copy.name}-wal").read_bytes() == b"unsaved pages"
    assert not wal.exists()
    assert read_name(stack.current) == "backup"


def test_the_safety_copy_holds_what_a_crash_left_in_the_wal(stack: Stack) -> None:
    """A crashed backend leaves its last commits in the WAL file; the copy has them."""
    live = sqlite3.connect(stack.current)
    live.execute("PRAGMA wal_autocheckpoint=0")
    live.execute("UPDATE course SET name = 'last commit'")
    live.commit()
    crashed = {name: (stack.data / name).read_bytes() for name in ("app.db", "app.db-wal")}
    live.close()
    for name, content in crashed.items():
        (stack.data / name).write_bytes(content)
    stack.state.write_text(DOWN)

    done = stack.restore(stack.backup)

    assert done.returncode == 0, done.stderr
    assert read_name(stack.safety_copy(done)) == "last commit"
    assert read_name(stack.current) == "backup"


def test_restore_into_an_empty_volume_claims_no_copy(stack: Stack) -> None:
    """With no current database there is nothing to save, and the restore says so."""
    stack.current.unlink()

    done = stack.restore(stack.backup)

    assert done.returncode == 0, done.stderr
    assert "No current database to save" in done.stdout and SAVED not in done.stdout
    assert read_name(stack.current) == "backup"


@pytest.mark.parametrize("name", ["app.db", "other.db"])
def test_backup_copies_the_database_the_url_names(stack: Stack, name: str) -> None:
    """The copy comes from ``DATABASE_URL``, also when it is not the default file."""
    make_db(stack.data / "other.db", "other")

    done = stack.run("backup", url=f"sqlite:////app/data/{name}")

    assert done.returncode == 0, done.stderr
    expected = "current" if name == "app.db" else "other"
    assert read_name(stack.root / done.stdout.strip()) == expected


def test_backup_fails_when_the_database_is_missing(stack: Stack) -> None:
    """No empty "backup" is written, and no empty database is created in its place."""
    done = stack.run("backup", url="sqlite:////app/data/missing.db")

    assert done.returncode != 0 and done.stdout == ""
    assert "No database to back up at" in done.stderr
    assert not (stack.data / "missing.db").exists()
    assert not list(stack.root.glob("backups/*"))


def test_restore_replaces_the_database_the_url_names(stack: Stack) -> None:
    """Only the configured database is replaced; the file at the default path stays."""
    other = stack.data / "other.db"
    make_db(other, "other")

    done = stack.restore(stack.backup, url="sqlite:////app/data/other.db")

    assert done.returncode == 0, done.stderr
    assert read_name(stack.safety_copy(done)) == "other"
    assert read_name(other) == "backup"
    assert read_name(stack.current) == "current"


@pytest.mark.parametrize(
    ("url", "reason"),
    [
        ("sqlite:////tmp/elsewhere.db", "is not on the volume"),
        ("sqlite://", "does not name a SQLite file"),
        ("postgresql://db/kitzur", "does not name a SQLite file"),
    ],
)
def test_restore_refuses_a_database_it_cannot_replace(stack: Stack, url: str, reason: str) -> None:
    """A path a one-off container cannot persist, or no file at all, stops before any change."""
    done = stack.restore(stack.backup, url=url)

    assert done.returncode != 0 and reason in done.stderr
    assert "stop" not in stack.log.read_text().split()
    assert read_name(stack.current) == "current"
