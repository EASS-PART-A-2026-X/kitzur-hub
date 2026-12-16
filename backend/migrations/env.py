"""Alembic environment: runs migrations on the connection the app (or the CLI) provides."""

from alembic import context
from sqlalchemy import Connection
from sqlmodel import SQLModel

from app.db import make_engine
from app.models import (
    course,
    exam_template,
    job,
    lecture,
    lecture_analysis,
    material,
    mock_exam,
    question,
    search_chunk,
    task,
)
from app.settings import get_settings

# Importing every model module registers its table on SQLModel.metadata for autogenerate.
MODEL_MODULES = (
    course,
    exam_template,
    job,
    lecture,
    lecture_analysis,
    material,
    mock_exam,
    question,
    search_chunk,
    task,
)


def run(connection: Connection) -> None:
    """Configure the migration context on an open connection and run the migrations.

    Args:
        connection: Open connection; the caller owns its transaction.
    """
    # Developer note: SQLite cannot ALTER most columns, so batch mode rebuilds the table.
    context.configure(
        connection=connection, target_metadata=SQLModel.metadata, render_as_batch=True
    )
    with context.begin_transaction():
        context.run_migrations()


provided = context.config.attributes.get("connection")
if provided is not None:
    run(provided)
else:
    with make_engine(get_settings().database_url).begin() as cli_connection:
        run(cli_connection)
