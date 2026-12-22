"""Clean the text of a typed final answer and of its key, so both are compared alike."""

import re
from collections.abc import Sequence

from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    FinalKey,
    SequenceFinalKey,
)

DASH = "-"
# Every dash a keyboard, a PDF or an editor writes for "-": hyphens, en and em dashes, the minus
# sign and the Hebrew maqaf.
DASHES = re.compile("[\u2010-\u2015\u2212\u05be]")
# Direction marks and zero-width characters that a Hebrew keyboard or a copied page adds.
INVISIBLE_MARKS = re.compile("[\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]")
FULL_STOP = "."


def clean(text: str) -> str:
    """Remove invisible marks and write every kind of dash as ``-``."""
    return DASHES.sub(DASH, INVISIBLE_MARKS.sub("", text))


def without_full_stop(text: str, names: Sequence[str]) -> str:
    """Drop the full stop that closes a typed list, unless a name in the key ends with one."""
    stripped = text.strip()
    if any(name.endswith(FULL_STOP) for name in names):
        return stripped
    return stripped.removesuffix(FULL_STOP)


def clean_key(key: FinalKey) -> FinalKey:
    """Return a key whose texts are cleaned like the student's."""
    match key:
        case SequenceFinalKey():
            return key.model_copy(update={"items": [clean(item) for item in key.items]})
        case EdgeListFinalKey():
            edges = [(clean(source), clean(target)) for source, target in key.edges]
            return key.model_copy(update={"edges": edges})
        case ExactStringFinalKey():
            return key.model_copy(update={"value": clean(key.value)})
    return key
