"""Tests for the file length checker."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_file_length


def write_lines(path: Path, count: int) -> None:
    """Write a file with the given number of lines.

    Args:
        path: File to create (parents are made).
        count: Number of lines.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("x = 1\n" * count)


def test_flags_long_file(tmp_path: Path) -> None:
    """A source file over 300 lines fails the check."""
    write_lines(tmp_path / "app" / "big.py", 301)
    assert check_file_length.main([str(tmp_path)]) == 1


def test_source_at_limit_passes(tmp_path: Path) -> None:
    """A source file of exactly 300 lines passes."""
    write_lines(tmp_path / "app" / "ok.py", 300)
    assert check_file_length.main([str(tmp_path)]) == 0


def test_test_file_limit(tmp_path: Path) -> None:
    """Test files may reach 400 lines."""
    write_lines(tmp_path / "tests" / "test_x.py", 350)
    write_lines(tmp_path / "src" / "a.test.tsx", 350)
    assert check_file_length.main([str(tmp_path)]) == 0
    write_lines(tmp_path / "tests" / "test_y.py", 401)
    assert check_file_length.main([str(tmp_path)]) == 1


def test_component_limit(tmp_path: Path) -> None:
    """A React component file over 200 lines fails."""
    write_lines(tmp_path / "src" / "Page.tsx", 201)
    assert check_file_length.main([str(tmp_path)]) == 1


def test_css_file_limit(tmp_path: Path) -> None:
    """CSS files follow the 300-line source limit."""
    write_lines(tmp_path / "src" / "app" / "ok.css", 300)
    assert check_file_length.main([str(tmp_path)]) == 0
    write_lines(tmp_path / "src" / "app" / "big.css", 301)
    assert check_file_length.main([str(tmp_path)]) == 1


def test_skips_generated(tmp_path: Path) -> None:
    """Generated files, migrations and dependency folders are not checked."""
    write_lines(tmp_path / "src" / "api" / "schema.d.ts", 900)
    write_lines(tmp_path / "src" / "api" / "generated.ts", 900)
    write_lines(tmp_path / "migrations" / "versions" / "0001_x.py", 900)
    write_lines(tmp_path / "node_modules" / "lib" / "index.ts", 900)
    write_lines(tmp_path / ".venv" / "lib" / "big.py", 900)
    assert check_file_length.main([str(tmp_path)]) == 0


def test_reports_offender(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Each offender is printed with its count and limit."""
    write_lines(tmp_path / "app" / "big.py", 301)
    check_file_length.main([str(tmp_path)])
    assert "big.py: 301 lines (limit 300)" in capsys.readouterr().out


def test_generated_name_elsewhere_is_checked(tmp_path: Path) -> None:
    """Only the generated files in src/api are skipped, not any file that shares their name."""
    write_lines(tmp_path / "src" / "lib" / "generated.ts", 301)
    assert check_file_length.main([str(tmp_path)]) == 1
