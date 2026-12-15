"""Lecture chunks for Search v2: groups of adjacent segments with an optional embedding."""

from kitzur_contracts.limits import RETRIEVAL_MODEL_MAX
from sqlalchemy import Column, Index, LargeBinary, Text
from sqlmodel import Field, SQLModel


class LectureChunk(SQLModel, table=True):
    """A run of adjacent transcript segments, searched as one unit by meaning.

    ``embedding`` holds the vector as packed little-endian ``float32`` values, written lazily;
    ``embedding_model`` names the model that made it, so a model change re-embeds the chunk.
    """

    __table_args__ = (Index("ix_lecturechunk_scope", "course_id", "lecture_id", "chunk_index"),)

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    lecture_id: int = Field(foreign_key="lecture.id", index=True, ondelete="CASCADE")
    chunk_index: int
    start_seg_index: int
    end_seg_index: int
    text: str = Field(sa_column=Column(Text, nullable=False))
    embedding: bytes | None = Field(default=None, sa_column=Column(LargeBinary, nullable=True))
    embedding_model: str | None = Field(default=None, max_length=RETRIEVAL_MODEL_MAX)
