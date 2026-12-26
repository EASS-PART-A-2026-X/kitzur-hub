"""The files holding the ready answers of the demo lectures, and which request each one answers.

Each file under ``recordings/`` is one agent output, named by the request it answers. Practice
cards are kept as one pool per lecture instead: a student picks how many to ask for, and the
transcript part sent with the request changes once the lecture is analyzed.

Developer note: this module needs only the contracts package, because a backend test also loads it
to prove that every request of the seeded lectures has its file.
"""

import hashlib
from collections import Counter
from pathlib import Path

from kitzur_contracts.lecture_analysis import PracticeCardDraft, PracticeCardsDraft
from kitzur_contracts.lecture_stream import PracticeCardsRequest
from kitzur_contracts.limits import LECTURE_CARDS_MIN, QUOTE_MAX
from kitzur_contracts.quotes import grounded_quote
from pydantic import BaseModel

RECORDINGS_DIR = Path(__file__).with_name("recordings")
RECORDING_FILE = "{kind}/{digest}.json"
# Enough of a SHA-256 to never collide over a few hundred files, and short enough to read.
DIGEST_CHARS = 16
# Separates the two names in the hashed key, so they cannot run into each other.
KEY_SEPARATOR = "\n"

# How many cards of each pool were already handed out, so the next click brings other cards.
_served: Counter[Path] = Counter()


def pool_key(request: PracticeCardsRequest) -> str:
    """Return the SHA-256 of what names a lecture's pool: its course and title."""
    names = KEY_SEPARATOR.join((request.course_name, request.lecture_title))
    return hashlib.sha256(names.encode()).hexdigest()


def usable_cards(
    pool: PracticeCardsDraft, request: PracticeCardsRequest
) -> list[PracticeCardDraft]:
    """Keep the cards whose quote is in the transcript part this request carries."""
    texts = {segment.segment_index: segment.text for segment in request.segments}
    return [
        card
        for card in pool.cards
        if card.segment_index in texts
        and grounded_quote(card.quote, texts[card.segment_index], QUOTE_MAX) is not None
    ]


def pick_cards(path: Path, request: PracticeCardsRequest) -> str | None:
    """Pick the asked number of cards from a lecture's pool, continuing where the last pick ended.

    Args:
        path: The pool file.
        request: The cards request.

    Returns:
        The cards as JSON text, or None when no card of the pool fits the request.
    """
    pool = PracticeCardsDraft.model_validate_json(path.read_text(encoding="utf-8"))
    cards = usable_cards(pool, request)
    if not cards:
        return None
    count = min(request.count or LECTURE_CARDS_MIN, len(cards))
    start = _served[path]
    _served[path] += count
    picked = [cards[(start + n) % len(cards)] for n in range(count)]
    return PracticeCardsDraft(cards=picked).model_dump_json()


def recording_name(request: BaseModel) -> str:
    """Name the file that answers a request.

    Developer note: the name comes from the typed request, not from the prompt text, so
    rewording a prompt keeps every recording valid.

    Args:
        request: The validated request of one agent run.

    Returns:
        The file's path relative to the recordings folder.
    """
    if isinstance(request, PracticeCardsRequest):
        digest = pool_key(request)
    else:
        digest = hashlib.sha256(request.model_dump_json().encode()).hexdigest()
    return RECORDING_FILE.format(kind=type(request).__name__, digest=digest[:DIGEST_CHARS])


def find_recording(request: BaseModel) -> str | None:
    """Return the recorded output of a request as JSON text, or None when there is none."""
    path = RECORDINGS_DIR / recording_name(request)
    if not path.is_file():
        return None
    if isinstance(request, PracticeCardsRequest):
        return pick_cards(path, request)
    return path.read_text(encoding="utf-8")
