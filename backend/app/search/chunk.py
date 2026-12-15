"""Grouping a lecture's segments into overlapping chunks, and the vector math for their embeddings.

Developer note: a single transcript segment is often a few words ("כן, בדיוק"), too little for an
embedding to mean anything. Chunks of about 750 characters carry a full thought, and one segment
of overlap keeps a thought that crosses a chunk boundary whole in one of them.
"""

import math
import sys
from array import array
from dataclasses import dataclass

from app import messages
from app.models.lecture import Segment

# A chunk aims for about one spoken paragraph: long enough to carry meaning for an embedding.
CHUNK_TARGET_CHARS = 750
# A chunk never grows past this by adding a segment; one longer segment is a chunk of its own.
CHUNK_MAX_CHARS = 1000
# Segments repeated at the start of the next chunk, so a boundary never splits a thought.
CHUNK_OVERLAP_SEGS = 1
# Segment texts inside a chunk are joined with one space.
SEGMENT_JOIN = " "
# Embeddings are stored as IEEE-754 float32 ("f"), little-endian on every machine.
FLOAT32 = "f"
LITTLE_ENDIAN = "little"


@dataclass(frozen=True)
class ChunkSpan:
    """One chunk of a lecture: its position, its inclusive segment range and its text."""

    chunk_index: int
    start_seg_index: int
    end_seg_index: int
    text: str


def chunk_segments(segments: list[Segment]) -> list[ChunkSpan]:
    """Group one lecture's segments into overlapping chunks, in order.

    Args:
        segments: The lecture's transcript segments.

    Returns:
        Chunks covering every segment; adjacent chunks share ``CHUNK_OVERLAP_SEGS`` segments.
    """
    spans: list[ChunkSpan] = []
    start = 0
    while start < len(segments):
        end = start
        size = len(segments[start].text)
        while (
            end + 1 < len(segments)
            and size < CHUNK_TARGET_CHARS
            and size + len(SEGMENT_JOIN) + len(segments[end + 1].text) <= CHUNK_MAX_CHARS
        ):
            end += 1
            size += len(SEGMENT_JOIN) + len(segments[end].text)
        text = SEGMENT_JOIN.join(seg.text for seg in segments[start : end + 1])
        spans.append(ChunkSpan(len(spans), start, end, text))
        if end + 1 >= len(segments):
            break
        # Overlap only when the chunk has more than the overlap, or the walk would never advance.
        start = max(end + 1 - CHUNK_OVERLAP_SEGS, start + 1)
    return spans


def pack_vector(vector: list[float]) -> bytes:
    """Pack a vector as little-endian float32 bytes.

    Args:
        vector: The embedding.

    Returns:
        Four bytes per value.

    Raises:
        ValueError: Any component is NaN or overflows float32 to infinity.
    """
    values = array(FLOAT32, vector)
    if not all(math.isfinite(v) for v in values):
        raise ValueError(messages.NON_FINITE_VECTOR)
    if sys.byteorder != LITTLE_ENDIAN:
        values.byteswap()
    return values.tobytes()


def unpack_vector(data: bytes) -> list[float]:
    """Read a vector written by ``pack_vector``.

    Args:
        data: Packed float32 bytes.

    Returns:
        The values.
    """
    values = array(FLOAT32)
    values.frombytes(data)
    if sys.byteorder != LITTLE_ENDIAN:
        values.byteswap()
    return values.tolist()


def cosine_similarity(a: list[float], b: list[float]) -> float:
    """Return the cosine of the angle between two vectors.

    Args:
        a: First vector.
        b: Second vector.

    Returns:
        A value in ``[-1, 1]``; 0 for a zero vector or vectors of different sizes.
    """
    if len(a) != len(b):
        return 0.0
    norm = math.sqrt(math.fsum(x * x for x in a)) * math.sqrt(math.fsum(y * y for y in b))
    if norm == 0.0 or not math.isfinite(norm):
        return 0.0
    score = math.fsum(x * y for x, y in zip(a, b, strict=True)) / norm
    return score if math.isfinite(score) else 0.0
