"""Tests for the transcript anonymizer script. Every name and number here is invented."""

import sys
from pathlib import Path

import pytest

from app.importers import import_transcript
from scripts import anonymize_transcript as script

VTT = """WEBVTT

00:00:01.000 --> 00:00:09.000
<v Tamar Oren>היום נדבר על עצים, ותודה שבאתם לשיעור הזה.</v>

00:00:50.000 --> 00:00:55.000
<v גיל-עד רימון>שאלה של תמרון.</v>
"""


@pytest.fixture
def anonymize(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Run the script on a file and return what it wrote."""

    def run(name: str, content: str, names: str = "", *options: str) -> str:
        source, target, names_file = tmp_path / name, tmp_path / "out.md", tmp_path / "names.txt"
        source.write_text(content, encoding="utf-8")
        names_file.write_text(names, encoding="utf-8")
        arguments = [str(source), str(target), "--names-file", str(names_file), *options]
        monkeypatch.setattr(sys, "argv", ["anonymize_transcript", *arguments])
        script.main()
        return target.read_text(encoding="utf-8")

    return run


def redact(text: str, *names: str) -> str:
    """Redact one text with the given names."""
    words = {word for name in names for word in script.name_words(name)}
    return script.redact(text, script.name_pattern(words))[0]


def test_title_is_redacted(anonymize) -> None:
    """A name in the title, taken from the file name or from --title, is redacted."""
    assert anonymize("עצים - Tamar.vtt", VTT).startswith("# עצים - [שם]\n")
    assert anonymize("a.vtt", VTT, "", "--title", "שיעור של Tamar Oren").startswith(
        "# שיעור של [שם]\n"
    )


@pytest.mark.parametrize(
    "word", ["אורי", "לאורי", "שלאורי", "ולאורי", "כשאורי", "וכשלאורי", "אוּרִי"]
)
def test_attached_hebrew_prefixes(word: str) -> None:
    """A name is found behind stacked prefixes and under niqqud."""
    assert redact(f"אמרתי {word}, בוא", "אורי") == "אמרתי [שם], בוא"


def test_longer_words_are_kept() -> None:
    """A name inside another word is not a match."""
    assert redact("פתרון אחרון", "רון") == "פתרון אחרון"


@pytest.mark.parametrize(
    ("name", "text"),
    [("ג'וני בר-לב", "ג׳וני"), ("ג'וני בר-לב", "בר לב"), ("Dana K", "dana k"), ("Dana", "dana_1")],
)
def test_other_spellings(name: str, text: str) -> None:
    """Quote style, hyphen, case and underscore do not hide a name."""
    assert "[שם]" in redact(text, name)
    assert name.split()[0].lower() not in redact(text, name).lower()


@pytest.mark.parametrize(
    "phone",
    [
        "0501234567",
        "050-1234567",
        "050-123-4567",
        "050 1234567",
        "050 - 123 45 67",
        "03-123-4567",
        "(03) 1234567",
        "+972-50-1234567",
        "+972 50 123 4567",
        "+972 (0)50-1234567",
        "972501234567",
    ],
)
def test_phone_formats(phone: str) -> None:
    """Israeli numbers are redacted whole, with or without separators and country code."""
    redacted = redact(f"חייגו {phone} עכשיו")
    assert not any(char.isdigit() for char in redacted)
    assert "[phone]" in redacted


@pytest.mark.parametrize(
    "text", ["0 3 5 1 2 3 4 5 6 7", "02.10.2026 18:00", "[00:05:01]", "0.0312", "1000000007"]
)
def test_other_numbers_are_kept(text: str) -> None:
    """Lists of digits, dates, timestamps and constants are not phone numbers."""
    assert redact(text) == text


def test_email_is_redacted_whole() -> None:
    """A known name inside an address does not leave the domain behind."""
    assert redact("כתבו ל dana@example.com", "Dana") == "כתבו ל [email]"


def test_leak_check_covers_the_header() -> None:
    """A name or contact detail left anywhere, also over a line break, is counted."""
    names = script.name_pattern(script.name_words("Tamar Oren"))
    assert script.count_leaks("# עצים - Tamar\n\n**[00:00:01] מרצה:** שלום", names) == 1
    assert script.count_leaks("# עצים\n\n050-123\n4567", names) == 1
    assert script.count_leaks("# עצים\n\n**[00:00:01] מרצה:** שלום", names) == 0


def test_leak_stops_before_writing(anonymize, tmp_path: Path) -> None:
    """A number wrapped over two lines is not redacted, so nothing is written."""
    wrapped = "# א\n\n**[00:00:01] מרצה:** חייגו 050-123\n4567\n"
    with pytest.raises(SystemExit, match="still present"):
        anonymize("a.md", wrapped)
    assert not (tmp_path / "out.md").exists()


def test_running_again_only_adds_the_new_names(anonymize) -> None:
    """Its own output comes back unchanged, and a name added later is the only difference."""
    first = anonymize("a.vtt", VTT)
    assert "Tamar" not in first
    assert "רימון" not in first
    assert anonymize("b.md", first) == first

    missed = first.replace("עצים", "עצים עם נועם")
    again = anonymize("b.md", missed, "# חסרים\nנועם\nמרצה\n")
    assert again == missed.replace("נועם", "[שם]")
    assert anonymize("b.md", again, "נועם\n") == again


def test_running_again_keeps_the_blocks(anonymize) -> None:
    """Neighbouring blocks of two students stay two blocks when the file is cleaned again."""
    two = "# א\n\n---\n\n**[00:00:01] סטודנט/ית:** שאלה\n\n**[00:00:02] סטודנט/ית:** נועם לא ידע\n"
    assert anonymize("a.md", two, "נועם") == two.replace("נועם", "[שם]")


def test_role_words_in_a_speaker_name_stay_in_the_text(anonymize) -> None:
    """A speaker called by role does not redact that word, and the output still imports."""
    named = "**[00:00:01] מרצה נועם:** שלום נועם, אני מרצה\n\n**[00:00:09] לא ידוע:** לא\n"
    output = anonymize("a.md", named)
    assert "שלום [שם], אני מרצה" in output
    assert output.endswith("לא ידוע:** לא\n")
    assert len(import_transcript("out.md", output.encode())[1].segments) == 2
