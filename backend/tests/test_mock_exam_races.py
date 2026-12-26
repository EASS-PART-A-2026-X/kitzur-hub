"""Two overlapping requests on one mock exam: no tick, submit, attempt or saved card is doubled."""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, suppress
from threading import Barrier, BrokenBarrierError, Lock

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event
from sqlmodel import Session

from app.models.mock_exam import MockExamQuestion
from tests.app_helpers import engine_of
from tests.stored_exam import CHOICE_RIGHT, FINAL_RIGHT, start, store_exam, submit, ticks_body

RACERS = 2
# Only a broken test waits this long: the racers either meet or free each other at once.
RENDEZVOUS_SECONDS = 5
WRITES = ("INSERT", "UPDATE")
TAKE_LOCK = "BEGIN IMMEDIATE"


@contextmanager
def meeting_before_writes(engine: Engine) -> Iterator[None]:
    """Hold each request at its first write until both have read, unless one waits for the lock.

    Developer note: without a write lock both requests get here with the same old row, so the
    race happens every time. With it the second request cannot read yet; its attempt to take
    the lock frees the first one.
    """
    barrier, counting = Barrier(RACERS), Lock()
    lock_takers = 0

    def meet(_connection, _cursor, statement: str, *_args) -> None:
        """Wait for the other request before a write, or free it when asking for the lock."""
        nonlocal lock_takers
        if statement == TAKE_LOCK:
            with counting:
                lock_takers += 1
                blocked = lock_takers == RACERS
            if blocked:
                barrier.abort()
        elif statement.startswith(WRITES):
            with suppress(BrokenBarrierError):
                barrier.wait(RENDEZVOUS_SECONDS)

    event.listen(engine, "before_cursor_execute", meet)
    try:
        yield
    finally:
        event.remove(engine, "before_cursor_execute", meet)


def race(client: TestClient, *calls: Callable[[], httpx.Response]) -> list[httpx.Response]:
    """Send the calls at the same time and return their responses in order."""
    with (
        meeting_before_writes(engine_of(client)),
        ThreadPoolExecutor(max_workers=RACERS) as pool,
    ):
        return [future.result() for future in [pool.submit(call) for call in calls]]


def test_only_one_submit_wins(client: TestClient, course_id: int) -> None:
    """Two tabs submit at once: one is graded, the other gets a 409 and changes nothing."""
    exam_id, q1, _ = store_exam(client, course_id)
    attempt_id = start(client, exam_id)["id"]

    responses = race(
        client,
        lambda: submit(client, attempt_id, {q1: [CHOICE_RIGHT]}),
        lambda: submit(client, attempt_id, {q1: [CHOICE_RIGHT, FINAL_RIGHT]}),
    )

    assert sorted(response.status_code for response in responses) == [200, 409]
    [winner] = [response.json() for response in responses if response.status_code == 200]
    assert client.get(f"/mock-exam-attempts/{attempt_id}").json() == winner


def test_ticks_on_two_questions_are_both_kept(client: TestClient, course_id: int) -> None:
    """Rubric saves of different questions overlap, and neither overwrites the other."""
    exam_id, q1, q2 = store_exam(client, course_id)
    with Session(engine_of(client)) as session:
        first, second = session.get(MockExamQuestion, q1), session.get(MockExamQuestion, q2)
        assert first is not None and second is not None
        second.parts, second.choose_k = [first.parts[2]], None
        session.add(second)
        session.commit()
    attempt_id = start(client, exam_id)["id"]
    submit(client, attempt_id, {})
    url = f"/mock-exam-attempts/{attempt_id}"

    responses = race(
        client,
        lambda: client.patch(f"{url}/rubric", json=ticks_body(q1)),
        lambda: client.patch(f"{url}/rubric", json=ticks_body(q2)),
    )

    assert [response.status_code for response in responses] == [200, 200]
    saved = client.get(url).json()
    assert [result["earned_points"] for result in saved["question_results"]] == [3, 3]
    assert (saved["earned_points"], saved["fully_graded"]) == (6, True)


def test_starting_twice_opens_one_attempt(client: TestClient, course_id: int) -> None:
    """Start pressed on two open cover pages gives both the same attempt."""
    exam_id = store_exam(client, course_id)[0]

    first, second = race(
        client,
        lambda: client.post(f"/mock-exams/{exam_id}/attempts"),
        lambda: client.post(f"/mock-exams/{exam_id}/attempts"),
    )

    assert first.json()["id"] == second.json()["id"]
    assert len(client.get(f"/mock-exams/{exam_id}/attempts").json()) == 1


def test_saving_a_part_twice_at_once_makes_one_card(client: TestClient, course_id: int) -> None:
    """A double click on "save to practice" leaves one practice question."""
    exam_id, q1, _ = store_exam(client, course_id)
    url = f"/mock-exams/{exam_id}/questions/{q1}/parts/a/save-to-practice"

    first, second = race(client, lambda: client.post(url), lambda: client.post(url))

    assert first.json()["id"] == second.json()["id"]
    assert len(client.get(f"/courses/{course_id}/questions").json()) == 1
