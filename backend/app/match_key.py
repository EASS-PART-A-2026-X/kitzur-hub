"""The key that decides when two short texts, such as titles or topics, are the same."""


def match_key(text: str) -> str:
    """Return the text in lowercase with its whitespace collapsed.

    Args:
        text: A title, topic or prompt.

    Returns:
        A key for comparing only, never for display.
    """
    return " ".join(text.lower().split())
