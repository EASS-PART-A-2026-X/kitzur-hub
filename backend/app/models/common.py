"""Pieces every resource module shares.

Each resource follows the same pattern:
    <Name>Base    shared fields and their limits
    <Name>        the table (table=True)
    <Name>Create  request body for POST (extra fields rejected)
    <Name>Update  request body for PATCH (every field optional)
    <Name>Public  response body (always includes id)
"""

from datetime import UTC, datetime
from typing import Annotated, ClassVar, Self

from pydantic import Field, JsonValue, TypeAdapter, model_validator
from sqlalchemy import JSON, DateTime, Dialect, TypeDecorator, false
from sqlmodel import Field as ColumnField
from sqlmodel import SQLModel
from sqlmodel._compat import SQLModelConfig

from app import messages
from app.settings import SQLITE_INT_MAX

# A JSON object as stored in a JSON column: typed values, never ``Any``.
type JsonObject = dict[str, JsonValue]

# SQLModel types model_config as SQLModelConfig, which a plain pydantic ConfigDict does not satisfy.
STRICT = SQLModelConfig(extra="forbid", str_strip_whitespace=True)

# A row id in a request body.
RowId = Annotated[int, Field(ge=1, le=SQLITE_INT_MAX)]

# A sha256 digest written as lowercase hex.
SHA256_HEX_LENGTH = 64


class UnsavedRowError(RuntimeError):
    """A row was used where the database must already have given it an id."""


def saved_id(value: int | None, what: str) -> int:
    """Return a row's database id, or fail loudly if the row was never flushed.

    Args:
        value: The row's ``id`` attribute.
        what: Name of the row for the error message.

    Returns:
        The id.

    Raises:
        UnsavedRowError: The id is still None.
    """
    if value is None:
        raise UnsavedRowError(messages.UNSAVED_ROW.format(what=what))
    return value


class UTCDateTime(TypeDecorator[datetime]):
    """Store timezone-aware UTC datetimes as naive UTC in SQLite and restore UTC on read."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Reject naive datetimes and strip tzinfo after converting to UTC."""
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError(messages.NAIVE_DATETIME)
        return value.astimezone(UTC).replace(tzinfo=None)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Attach UTC tzinfo to timestamps read back from the database."""
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class TypedJson[T](TypeDecorator[T]):
    """A JSON column read back through a Pydantic type, so rows are typed, never raw dicts."""

    impl = JSON
    cache_ok = True

    def __init__(self, adapter: TypeAdapter[T]) -> None:
        """Remember the adapter that dumps and validates the column's values.

        Args:
            adapter: Adapter for the stored type, such as ``TypeAdapter(list[Stimulus])``.
        """
        super().__init__()
        self.adapter = adapter

    def process_bind_param(self, value: T | None, dialect: Dialect) -> JsonValue:
        """Dump the value to JSON-ready data before writing."""
        return None if value is None else self.adapter.dump_python(value, mode="json")

    def process_result_value(self, value: JsonValue, dialect: Dialect) -> T | None:
        """Validate stored JSON back into the typed value."""
        return None if value is None else self.adapter.validate_python(value)


class DemoFlag(SQLModel):
    """Marks a row the seed inserted, which visitors of the public demo cannot delete.

    Only table classes inherit it: absent from every API schema, no request can read or clear it.
    """

    is_demo: bool = ColumnField(default=False, sa_column_kwargs={"server_default": false()})


class UpdateSchema(SQLModel):
    """Base for PATCH bodies.

    Developer note: PATCH distinguishes three cases per field: absent (leave as is),
    a value (set it) and an explicit null. Explicit null is only legal for columns
    that are nullable in the table; for the rest it must be a 422, not a database
    error. Subclasses list those columns in ``NOT_NULL``.
    """

    model_config = STRICT
    NOT_NULL: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="after")
    def reject_null_for_required(self) -> Self:
        """Reject an explicit null for a field the table requires.

        Returns:
            The validated model.

        Raises:
            ValueError: If a NOT_NULL field was sent as null.
        """
        for name in self.model_fields_set & self.NOT_NULL:
            if getattr(self, name) is None:
                raise ValueError(messages.FIELD_NOT_NULL.format(name=name))
        return self
