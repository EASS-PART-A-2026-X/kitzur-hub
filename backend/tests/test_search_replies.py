"""A student's question found in a lecture brings the lecturer's reply with it."""

import pytest
from fastapi.testclient import TestClient
from kitzur_contracts.enums import SpeakerRole
from sqlalchemy import Engine
from sqlmodel import Session

from app.models.lecture import Lecture
from app.search.retrieve import RESULT_LIMIT
from tests.app_helpers import add_lecture, engine_of, search

QUESTION = "למה לא לנסות תתי-קבוצות?"
REPLY = "אפשר, אבל זה אקספוננציאלי."


def _add_dialogue(engine: Engine, course_id: int, texts: list[str], students: set[int]) -> int:
    """Store a lecture where a student says the segments in ``students``; return its id."""
    lecture_id = add_lecture(engine, course_id, texts)
    with Session(engine) as session:
        lecture = session.get_one(Lecture, lecture_id)
        lecture.segments = [
            segment.model_copy(update={"speaker": SpeakerRole.STUDENT})
            if i in students
            else segment
            for i, segment in enumerate(lecture.segments)
        ]
        session.add(lecture)
        session.commit()
    return lecture_id


def test_a_student_question_brings_the_lecturer_reply(client: TestClient, course_id: int) -> None:
    """The reply shares no word with the question, yet follows it in the results."""
    engine = engine_of(client)
    lec = _add_dialogue(engine, course_id, ["פתיחה", QUESTION, REPLY], {1})

    assert search(engine, course_id, QUESTION) == [(lec, 1), (lec, 2)]


@pytest.mark.parametrize("students", [set(), {1, 2}])
def test_only_a_lecturer_reply_to_a_student_is_added(
    client: TestClient, course_id: int, students: set[int]
) -> None:
    """A lecturer's own line, or a student followed by a student, brings nothing extra."""
    engine = engine_of(client)
    lec = _add_dialogue(engine, course_id, ["פתיחה", QUESTION, REPLY], students)

    assert search(engine, course_id, QUESTION) == [(lec, 1)]


def test_a_question_that_ends_the_lecture_has_no_reply(client: TestClient, course_id: int) -> None:
    """The last segment has nothing after it."""
    engine = engine_of(client)
    lec = _add_dialogue(engine, course_id, ["פתיחה", QUESTION], {1})

    assert search(engine, course_id, QUESTION) == [(lec, 1)]


def test_replies_never_push_out_a_hit(client: TestClient, course_id: int) -> None:
    """Every place in ``RESULT_LIMIT`` keeps its hit; the replies come after, each one once."""
    engine = engine_of(client)
    texts = [QUESTION, REPLY] * RESULT_LIMIT
    questions = range(0, len(texts), 2)
    _add_dialogue(engine, course_id, texts, set(questions))

    hits = [index for _, index in search(engine, course_id, QUESTION)]

    assert sorted(hits[:RESULT_LIMIT]) == list(questions)
    assert sorted(hits[RESULT_LIMIT:]) == [index + 1 for index in questions]
