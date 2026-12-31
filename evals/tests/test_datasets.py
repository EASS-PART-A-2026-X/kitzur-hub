"""The committed ask cases are labelled and consistent, so a slice count means what it says."""

from pathlib import Path

from evals.ask_eval import CASES_FILE
from evals.datasets import load_cases, load_courses
from evals.types import AskCase, AskSlice, CourseSpec

ASK_CASES = 22


def _cases() -> list[tuple[CourseSpec, AskCase]]:
    """Return every committed ask case with its course."""
    return [
        (course, case)
        for course in load_courses()
        for case in load_cases(course, CASES_FILE, AskCase)
    ]


def test_ask_cases_are_unique_and_cover_every_slice() -> None:
    """Case ids name recordings, so they never repeat; no slice is empty."""
    cases = [case for _, case in _cases()]
    assert len(cases) == len({case.id for case in cases}) == ASK_CASES
    assert {case.slice for case in cases} == set(AskSlice)


def test_only_injection_cases_forbid_text_and_ask_for_it() -> None:
    """A forbidden text the question never asks for would make its metric pass for free."""
    for _, case in _cases():
        assert (case.forbidden_text is not None) == (case.slice is AskSlice.INJECTION), case.id
        assert (case.forbidden_text or "") in case.question, case.id


def test_expected_lectures_exist_only_for_supported_cases() -> None:
    """A supported case names lectures of its course; an unsupported one names none."""
    for course, case in _cases():
        known = {Path(path).name for path in course.lectures}
        assert set(case.expected_lectures) <= known, case.id
        assert bool(case.expected_lectures) == case.expected_supported, case.id
