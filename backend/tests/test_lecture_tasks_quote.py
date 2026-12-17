"""A lecture task keeps the whole sentence that states it, not a clipped citation."""

from fastapi.testclient import TestClient

from tests.lecture_analysis_helpers import (
    CARDS,
    HITS,
    LECTURER,
    SECTIONS,
    TRANSCRIPT,
    LectureAI,
    add_transcript,
    analyze,
    cards,
    radar,
    summary,
    task_draft,
    tasks,
)
from tests.test_search import engine_of

# The EASS lecture 1 project sentence: 126 characters, past the 120-character citation limit.
PROJECT_SENTENCE = (
    "לונג סטורי שורט. אז יהיה לכם פה כאילו שלושה מיקרוסרוויסים, אפילו ארבעה, בקנד, פרונט אנד. "
    "DB ונגיד עוד מיקרוסרוויס בקנדי של AI"
)
PROJECT_BLOCK = (
    "אולי אפילו ארבע שנים, לא כותב קוד. אבל אם אתם עובדים על איזה פרויקט, אתם צריכים לדעת. "
    f"{PROJECT_SENTENCE}. חשוב להכניס את הדברים האלה."
)


def test_task_saves_its_full_task_sentence(client: TestClient, course_id: int) -> None:
    """The saved task quote is the model's whole task sentence, not cut at 120 characters."""
    lecture_id = add_transcript(
        engine_of(client), course_id, [*TRANSCRIPT, (LECTURER, PROJECT_BLOCK)]
    )
    project = task_draft(5, PROJECT_SENTENCE, title="פרויקט: שלושה מיקרוסרוויסים", kind="project")
    ai = LectureAI([radar(HITS)], [summary(SECTIONS)], [cards(CARDS)], [tasks([project])])

    job = analyze(client, lecture_id, ai)

    assert job["status"] == "done", job["error"]
    saved = client.get(f"/lectures/{lecture_id}/analysis").json()["tasks"]
    assert [(task["title"], task["quote"]) for task in saved] == [
        ("פרויקט: שלושה מיקרוסרוויסים", PROJECT_SENTENCE)
    ]
