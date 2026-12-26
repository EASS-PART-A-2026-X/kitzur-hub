"""The real app, telling a test in another process when an upload reaches its database write.

Only the server process may import this module: the listener below hears every engine.
"""

import os

from sqlalchemy import Engine, event

from app.main import create_app
from tests.live_server import upload_signal

MATERIAL_INSERT = "INSERT INTO material"


@event.listens_for(Engine, "before_cursor_execute")
def announce_write(_conn, _cursor, statement: str, *_rest: object) -> None:
    """Create the signal file just before SQLite asks for the write lock."""
    if statement.startswith(MATERIAL_INSERT):
        upload_signal(os.environ["DATABASE_URL"]).touch()


app = create_app(seed_demo=False)
