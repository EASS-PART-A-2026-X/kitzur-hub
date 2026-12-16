"""Recording files: where each one lives, and reading and writing them losslessly.

A case's recording is readable JSON (``<suite>/<case_id>.json``). A course's chunk embeddings are
large vectors, so they are gzipped (``embeddings/<course>.json.gz``).
"""

import gzip
from dataclasses import dataclass
from pathlib import Path

from evals import messages
from evals.types import JSON_INDENT, UTF8, Recording

JSON_SUFFIX = ".json"
GZIP_SUFFIX = ".json.gz"
EMBEDDINGS_FOLDER = "embeddings"
LINE_BREAK = "\n"
# Live models sometimes write an em dash in Hebrew prose. The repo bans the character in tracked
# text, so it is stored as its JSON escape, which parsing turns back into the same character.
EM_DASH = chr(0x2014)
EM_DASH_ESCAPE = f"\\u{ord(EM_DASH):04x}"
# A fixed gzip timestamp keeps a re-recorded file byte-identical when nothing changed.
GZIP_MTIME = 0


class RecordingError(RuntimeError):
    """A recording is missing, stale, or could not be saved; the case fails with this text.

    Developer note: deliberately not an ``httpx.HTTPError``. The backend turns those into
    "AI unavailable", and search treats that as "skip the AI legs", which would hide a stale
    recording behind a quietly worse answer.
    """


class RecordingMissing(RecordingError):
    """No recording file exists for a key."""


@dataclass(frozen=True)
class RecordingKey:
    """Which recording a transport replays or writes.

    Attributes:
        folder: A suite name, or ``embeddings`` for a course's chunk embeddings.
        name: The case id, or the course slug.
        compressed: Store the file gzipped.
    """

    folder: str
    name: str
    compressed: bool = False

    def path(self, root: Path) -> Path:
        """Return the recording file under ``root``."""
        suffix = GZIP_SUFFIX if self.compressed else JSON_SUFFIX
        return root / self.folder / f"{self.name}{suffix}"

    def __str__(self) -> str:
        """Name the recording as ``<folder>/<name>`` in messages."""
        return f"{self.folder}/{self.name}"


def embeddings_key(course_slug: str) -> RecordingKey:
    """Return the key of a course's gzipped chunk embedding recording."""
    return RecordingKey(EMBEDDINGS_FOLDER, course_slug, compressed=True)


def dump_recording(recording: Recording) -> str:
    """Serialize a recording as indented JSON with every em dash escaped."""
    text = recording.model_dump_json(indent=JSON_INDENT) + LINE_BREAK
    return text.replace(EM_DASH, EM_DASH_ESCAPE)


def write_recording(key: RecordingKey, root: Path, recording: Recording) -> Path:
    """Write a recording under ``root``, gzipped when the key asks for it.

    Returns:
        The file written.
    """
    path = key.path(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    data = dump_recording(recording).encode(UTF8)
    path.write_bytes(gzip.compress(data, mtime=GZIP_MTIME) if key.compressed else data)
    return path


def read_recording(key: RecordingKey, root: Path) -> Recording:
    """Read a recording from ``root``.

    Raises:
        RecordingMissing: The file does not exist.
    """
    path = key.path(root)
    if not path.is_file():
        raise RecordingMissing(messages.RECORDING_MISSING.format(key=key, path=path))
    data = path.read_bytes()
    return Recording.model_validate_json(gzip.decompress(data) if key.compressed else data)
