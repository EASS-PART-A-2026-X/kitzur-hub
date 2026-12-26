"""Schema migrations at startup: Alembic, with in-place adoption of pre-Alembic databases."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, inspect

from app.db import mark_seed_pending
from app.write_lock import begin_write

BACKEND_ROOT = Path(__file__).resolve().parent.parent


def alembic_config() -> Config:
    """Build the Alembic configuration for this backend.

    Returns:
        A config pointing at ``backend/migrations``.
    """
    config = Config(BACKEND_ROOT / "alembic.ini")
    config.set_main_option("script_location", str(BACKEND_ROOT / "migrations"))
    return config


def upgrade_database(engine: Engine) -> None:
    """Bring a database to the newest schema.

    Developer note: databases created before Alembic (``create_all``) have no
    ``alembic_version`` table and may hold only part of the baseline schema, so the baseline
    revision creates just the tables that are missing and keeps the rest. The write lock is
    taken up front, so two processes starting together cannot both migrate. A database with no
    tables is new, so it is marked for the demo seed (``app/seed.py``).

    Args:
        engine: Engine bound to the database to upgrade.
    """
    config = alembic_config()
    with engine.connect() as connection:
        begin_write(connection)
        created = not inspect(connection).get_table_names()
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
        if created:
            mark_seed_pending(connection, True)
        connection.commit()
