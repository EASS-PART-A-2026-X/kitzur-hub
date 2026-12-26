"""The transcript anonymizer removes names, not the ordinary words that look like them."""

import sys
from datetime import date
from pathlib import Path

import pytest

from app.importers import import_transcript
from scripts.anonymize_transcript import REDACTED, main, redact_names

NAMES = {"אורי", "בר", "של"}


def test_names_are_removed_with_their_prefixes() -> None:
    """A name goes even when a one-letter preposition is attached to it."""
    assert redact_names("שאלה לאורי, ואורי ענה", NAMES, set()) == (
        f"שאלה {REDACTED}, {REDACTED} ענה",
        2,
    )


def test_a_listed_word_is_kept_while_the_name_inside_it_still_goes() -> None:
    """The device label word "של" and "כבר" (כ+בר) stay, and בר itself is still removed."""
    text = "כבר ראינו את הפתרון של בר, תודה לבר"
    assert redact_names(text, NAMES, {"של", "כבר"}) == (
        f"כבר ראינו את הפתרון של {REDACTED}, תודה {REDACTED}",
        2,
    )


@pytest.mark.parametrize(
    ("option", "held_on"), [([], None), (["--held-on", "2020-01-07"], date(2020, 1, 7))]
)
def test_the_header_never_copies_the_source_date_or_length(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, option: list[str], held_on: date | None
) -> None:
    """The date is the one asked for, and the length is the last timestamp."""
    source, target, names = (tmp_path / name for name in ("in.md", "out.md", "names.txt"))
    source.write_text(
        "# שיעור\n\n- **תאריך:** 2019-05-05\n- **אורך:** 01:00:00\n\n---\n\n"
        "**[00:00:01] דנה:** שלום\n\n**[00:10:00] נועם:** שאלה\n",
        encoding="utf-8",
    )
    names.write_text("אורי\n", encoding="utf-8")
    argv = ["anonymize", str(source), str(target), "--names-file", str(names), *option]
    monkeypatch.setattr(sys, "argv", argv)

    main()

    _, transcript = import_transcript(target.name, target.read_bytes())
    assert transcript.held_on == held_on
    assert "- **אורך:** 00:10:00" in target.read_text(encoding="utf-8")
