"""One spelling for Hebrew text that is compared or searched: no niqqud, straight quotes."""

import re

# Hebrew combining marks only: the maqaf (U+05BE) and the other punctuation in the range stay.
NIQQUD = re.compile("[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]")
DOUBLE_QUOTES = re.compile("[\u05f4\u201c-\u201f]")
SINGLE_QUOTES = re.compile("[\u05f3\u2018-\u201b]")


def normalize_marks(text: str) -> str:
    """Strip niqqud and write gershayim, geresh and curly quotes as ``"`` and ``'``."""
    straight = SINGLE_QUOTES.sub("'", DOUBLE_QUOTES.sub('"', text))
    return NIQQUD.sub("", straight)
