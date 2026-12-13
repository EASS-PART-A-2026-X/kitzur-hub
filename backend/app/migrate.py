"""Schema migrations at startup: Alembic, with in-place adoption of pre-Alembic databases."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, inspect

BACKEND_ROOT = Path(__file__).resolve().parent.parent
BASELINE = "0001"
VERSION_TABLE = "alembic_version"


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

    Developer note: databases created before Alembic (``create_all``) already hold the
    baseline schema but no ``alembic_version`` table, so they are stamped at the baseline
    first instead of having it applied again. On SQLite the write lock is taken up front
    (``BEGIN IMMEDIATE``), so two processes starting together cannot both decide to stamp.

    Args:
        engine: Engine bound to the database to upgrade.
    """
    config = alembic_config()
    with engine.connect() as connection:
        if engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN IMMEDIATE")
        config.attributes["connection"] = connection
        tables = set(inspect(connection).get_table_names())
        if tables and VERSION_TABLE not in tables:
            command.stamp(config, BASELINE)
        command.upgrade(config, "head")
        connection.commit()
