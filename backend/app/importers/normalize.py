"""Turning a raw transcript into stored segments: merge, anonymize, split long text, hash."""

import hashlib
from collections import Counter

from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.speakers import SPEAKER_LABELS

from app import messages
from app.importers.common import (
    MAX_TRANSCRIPT_CHARS,
    NormalizedTranscript,
    RawSegment,
    RawTranscript,
    TranscriptError,
)
from app.importers.parsing import clean
from app.models.lecture import Segment

MERGE_GAP_SEC = 30


MERGE_MAX_CHARS = 1500


def merge(segments: list[RawSegment]) -> list[RawSegment]:
    """Merge consecutive blocks from the same speaker.

    Zoom emits one block per short utterance. Merging keeps the transcript
    readable while the gap and size caps keep timestamps meaningful. Blocks with
    no speaker name are never merged: two unattributed paragraphs are not known
    to come from the same person.

    Args:
        segments: Blocks sorted by start time.

    Returns:
        A new list of merged blocks.
    """
    merged: list[RawSegment] = []
    for seg in segments:
        last = merged[-1] if merged else None

        # If the last segment is the same speaker and the gap is less than the merge gap, merge the
        # segments.
        if (
            last is not None
            and last.name is not None
            and last.name == seg.name
            and seg.start_sec - last.end_sec <= MERGE_GAP_SEC
            and len(last.text) + len(seg.text) + 1 <= MERGE_MAX_CHARS
        ):
            last.text = f"{last.text} {seg.text}"
            last.end_sec = max(last.end_sec, seg.end_sec)
        else:
            merged.append(RawSegment(seg.start_sec, seg.end_sec, seg.name, seg.text))
    return merged


def speaker_roles(segments: list[RawSegment]) -> dict[str | None, SpeakerRole]:
    """Map every real name to an anonymous role.

    Developer note: the lecturer is the named speaker with the most transcribed
    characters. Zoom misattributes lines fairly often, but over a whole lecture
    the lecturer still dominates by a wide margin, so this is stable in practice.
    Everyone else becomes a student; a missing name stays unknown. A file that is
    already anonymized (names equal to the role labels) keeps its labels as is.

    Args:
        segments: Raw blocks with real names.

    Returns:
        A mapping from name (or None) to a speaker role.
    """
    labels = {label: role for role, label in SPEAKER_LABELS.items()}
    volume: Counter[str] = Counter()

    # Count the volume of each speaker (counting array).
    for seg in segments:
        if seg.name and seg.name not in labels:
            volume[seg.name] += len(seg.text)

    # Create a mapping from name (or None) to a role.
    roles: dict[str | None, SpeakerRole] = {None: SpeakerRole.UNKNOWN, **labels}
    lecturer = volume.most_common(1)[0][0] if volume else None
    for name in volume:
        # If the name is the lecturer, set the role to LECTURER, otherwise set the role to STUDENT.
        roles[name] = SpeakerRole.LECTURER if name == lecturer else SpeakerRole.STUDENT
    return roles


def split_text(text: str, limit: int = MERGE_MAX_CHARS) -> list[str]:
    """Split text into chunks of at most ``limit`` characters on word boundaries.

    Args:
        text: Cleaned text.
        limit: Maximum chunk length.

    Returns:
        Non-empty chunks in order.
    """
    chunks: list[str] = []
    current = ""

    # Split the text into words and split the words into chunks.
    for word in text.split(" "):
        while len(word) > limit:  # a single "word" longer than the limit
            if current:
                chunks.append(current)
                current = ""
            chunks.append(word[:limit])
            word = word[limit:]
        candidate = f"{current} {word}" if current else word
        if len(candidate) <= limit:
            current = candidate
        else:
            chunks.append(current)
            current = word

    # If there is any text left, add it to the chunks.
    if current:
        chunks.append(current)
    return chunks


def normalize(raw: RawTranscript) -> NormalizedTranscript:
    """Turn parser output into anonymized, size-checked segments plus a content hash.

    Args:
        raw: Parser output.

    Returns:
        The normalized transcript.

    Raises:
        TranscriptError: If nothing usable remains or the text is too long.
    """
    # Create a list of RawSegment objects from the raw segments.
    blocks = [
        RawSegment(
            s.start_sec, max(s.end_sec, s.start_sec), clean(s.name or "") or None, clean(s.text)
        )
        for s in raw.segments
    ]

    # Sort the blocks by start time.
    blocks = sorted((b for b in blocks if b.text), key=lambda b: b.start_sec)

    # If there are no blocks, raise an error.
    if not blocks:
        raise TranscriptError(messages.TRANSCRIPT_EMPTY)

    # If the total length of the blocks is greater than the maximum allowed length, raise an error.
    if sum(len(b.text) for b in blocks) > MAX_TRANSCRIPT_CHARS:
        raise TranscriptError(messages.TRANSCRIPT_TOO_LONG.format(limit=MAX_TRANSCRIPT_CHARS))

    # Merge the blocks.
    blocks = merge(blocks)

    # Create a mapping from name (or None) to a role.
    roles = speaker_roles(blocks)

    # Create a list of Segment objects from the blocks.
    segments = [
        Segment(start_sec=b.start_sec, end_sec=b.end_sec, speaker=roles[b.name], text=chunk)
        for b in blocks
        for chunk in split_text(b.text)
    ]

    # Create a fingerprint of the segments.
    # Developer note: hashed with the Hebrew label, as before roles were stored in English,
    # so lectures imported earlier keep their hash and are still found as duplicates.
    fingerprint = "\n".join(f"{SPEAKER_LABELS[s.speaker]}|{s.text}" for s in segments)

    # Create a NormalizedTranscript object from the raw transcript.
    return NormalizedTranscript(
        title=clean(raw.title or "")[:200] or None,
        held_on=raw.held_on,
        segments=segments,
        duration_sec=max(raw.duration_sec or 0.0, max(s.end_sec for s in segments)),
        sha256=hashlib.sha256(fingerprint.encode("utf-8")).hexdigest(),
    )
