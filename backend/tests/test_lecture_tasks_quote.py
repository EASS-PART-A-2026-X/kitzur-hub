"""A lecture task keeps the whole sentence that states it, not a clipped citation."""

from fastapi.testclient import TestClient

from tests.app_helpers import engine_of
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


def test_a_reworded_task_already_started_is_not_added_again(
    client: TestClient, course_id: int
) -> None:
    """A re-run that titles a done task differently keeps the one task for that sentence."""
    lecture_id = add_transcript(
        engine_of(client), course_id, [*TRANSCRIPT, (LECTURER, PROJECT_BLOCK)]
    )

    def run(title: str) -> None:
        """Analyze the lecture with the project sentence extracted under ``title``."""
        found = tasks([task_draft(5, PROJECT_SENTENCE, title=title)])
        ai = LectureAI([radar(HITS)], [summary(SECTIONS)], [], [found])
        assert analyze(client, lecture_id, ai)["status"] == "done"

    run("פרויקט")
    [first] = client.get(f"/courses/{course_id}/tasks").json()
    client.patch(f"/tasks/{first['id']}", json={"status": "done"})

    run("הגשת הפרויקט")

    saved = client.get(f"/courses/{course_id}/tasks").json()
    assert [(task["id"], task["title"]) for task in saved] == [(first["id"], "פרויקט")]
