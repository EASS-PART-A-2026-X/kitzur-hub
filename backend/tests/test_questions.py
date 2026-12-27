"""Practice questions v2 over HTTP: create, practice without keys, graded attempts, filters."""

from fastapi.testclient import TestClient

from app.routers.questions import PRACTICE_COUNT_MAX
from tests.answer_keys import KEY_FIELDS, field_names
from tests.question_bodies import (
    CHOICE,
    GRAPH,
    MULTI,
    NUMBER,
    ONE_CHOICE,
    ONE_RUBRIC,
    RUBRIC,
    choice,
    final,
    rubric,
)
from tests.test_lectures import insert_lecture


def create(client: TestClient, course_id: int, body: dict) -> dict:
    """Create a question and return the response body."""
    response = client.post(f"/courses/{course_id}/questions", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def attempt(client: TestClient, question_id: int, *answers: dict) -> dict:
    """Post an attempt and return the response (status checked by the caller)."""
    response = client.post(f"/questions/{question_id}/attempts", json={"answers": list(answers)})
    return {"status": response.status_code, **response.json()}


def tick(client: TestClient, attempt_id: int, *ticks: dict) -> dict:
    """Save rubric ticks on an attempt and return the response (status checked by the caller)."""
    response = client.patch(f"/attempts/{attempt_id}/rubric", json={"rubric": list(ticks)})
    return {"status": response.status_code, **response.json()}


def test_create_computes_points_and_keeps_keys(client: TestClient, course_id: int) -> None:
    """The detail response carries keys; points are the sum of the top-level parts."""
    body = create(client, course_id, MULTI)
    assert (body["points"], body["choice_mode"], body["attempt_count"]) == (14.0, "mandatory", 0)
    read = client.get(f"/questions/{body['id']}").json()
    assert read["parts"][0]["correct_index"] == 2
    assert read["parts"][1]["sub_parts"][0]["final_key"]["value"] == 9


def test_invalid_bodies_are_rejected(client: TestClient, course_id: int) -> None:
    """Part shapes, unknown stimulus refs and a choose_k that leaves nothing out are 422."""
    url = f"/courses/{course_id}/questions"
    bad_choice = {**ONE_CHOICE, "parts": [{**CHOICE, "correct_index": 9}]}
    unknown_ref = {**ONE_CHOICE, "parts": [{**CHOICE, "stimulus_refs": ["nope"]}]}
    for body in (bad_choice, unknown_ref, {**ONE_CHOICE, "choose_k": 1}, {"prompt": "x"}):
        assert client.post(url, json=body).status_code == 422


def test_lecture_must_belong_to_course(client: TestClient, course_id: int) -> None:
    """Neither a question nor a part's grounding can point at another course's lecture."""
    other = client.post("/courses", json={"name": "B", "code": "B", "semester": "S"}).json()["id"]
    foreign = insert_lecture(client, other)
    grounded = {**RUBRIC, "grounding": {"lecture_id": foreign, "timestamp": "0:34:10"}}
    url = f"/courses/{course_id}/questions"
    for body in ({**ONE_RUBRIC, "lecture_id": foreign}, {**ONE_RUBRIC, "parts": [grounded]}):
        response = client.post(url, json=body)
        assert (response.status_code, "not part of course" in response.json()["detail"]) == (
            422,
            True,
        )


def test_practice_never_shows_keys_or_solutions(client: TestClient, course_id: int) -> None:
    """No key, model solution or rubric appears at any depth before the student submits."""
    create(client, course_id, MULTI)
    [question] = client.get(f"/courses/{course_id}/practice").json()
    assert not field_names(question) & KEY_FIELDS
    assert question["parts"][0]["options"] == CHOICE["options"]
    sub = question["parts"][1]["sub_parts"]
    assert (sub[0]["final_format"], sub[1]["answer_type"]) == ("number", "rubric")


def test_attempt_grades_every_part_and_reveals_keys(client: TestClient, course_id: int) -> None:
    """Submitting grades choice and final parts and reveals every key; ticks then regrade.

    The result shows the rubric part's model solution and rubric only after submitting.
    """
    question_id = create(client, course_id, MULTI)["id"]
    result = attempt(client, question_id, choice("a", 2), final("b", " 9.4 "))
    assert result["status"] == 201
    assert (result["correct"], result["earned_points"], result["max_points"]) == (False, 10.0, 14.0)
    by_id = {r["part_id"]: r for r in result["part_results"]}
    assert (by_id["a"]["correct_index"], by_id["b"]["final_key"]["value"]) == (2, 9)
    assert (by_id["c"]["model_solution"], len(by_id["c"]["rubric"])) == (
        RUBRIC["model_solution"],
        2,
    )
    assert (by_id["c"]["answered"], by_id["c"]["earned"]) == (False, 0.0)
    ticked = tick(client, result["id"], rubric("c", "light"))
    assert (ticked["status"], ticked["correct"], ticked["earned_points"]) == (200, True, 13.0)
    by_id = {r["part_id"]: r for r in ticked["part_results"]}
    assert (by_id["c"]["earned"], by_id["c"]["ticked"], by_id["a"]["correct"]) == (
        3.0,
        ["light"],
        True,
    )
    retick = tick(client, result["id"], rubric("c"))
    assert (retick["earned_points"], retick["correct"]) == (10.0, False)


def test_unanswered_part_scores_zero(client: TestClient, course_id: int) -> None:
    """A part left out earns nothing and makes the attempt wrong."""
    question_id = create(client, course_id, MULTI)["id"]
    result = attempt(client, question_id, choice("a", 2))
    by_id = {r["part_id"]: r for r in result["part_results"]}
    assert (result["correct"], result["earned_points"]) == (False, 4.0)
    assert (by_id["b"]["answered"], by_id["b"]["earned"]) == (False, 0.0)


def test_rubric_only_question_submits_no_answers(client: TestClient, course_id: int) -> None:
    """A question of rubric parts is submitted empty, which reveals its solution."""
    question_id = create(client, course_id, ONE_RUBRIC)["id"]
    result = attempt(client, question_id)
    assert (result["status"], result["part_results"][0]["model_solution"]) == (
        201,
        RUBRIC["model_solution"],
    )
    assert tick(client, result["id"], rubric("c", "cut", "light"))["correct"] is True


def test_server_rejects_answers_that_do_not_fit(client: TestClient, course_id: int) -> None:
    """Unknown parts, the wrong answer type, bad options and numbers are 422 with a code."""
    question_id = create(client, course_id, MULTI)["id"]
    cases = [
        (choice("zz", 0), "unknown_part", "zz"),
        (choice("q", 0), "unknown_part", "q"),
        (final("a", "2"), "wrong_answer_type", "a"),
        (choice("a", 5), "choice_out_of_range", "a"),
        (final("b", "nine"), "number_invalid", "b"),
        (final("b", "inf"), "number_invalid", "b"),
    ]
    for answer, code, part_id in cases:
        result = attempt(client, question_id, answer)
        detail = result["detail"]
        assert (result["status"], detail["code"], detail["part_id"]) == (422, code, part_id), answer
    for body in ((choice("a", 1), choice("a", 2)), (rubric("c", "cut"),)):
        assert attempt(client, question_id, *body)["status"] == 422
    assert client.get(f"/courses/{course_id}/practice/summary").json()["attempts"] == 0


def test_rubric_ticks_are_checked(client: TestClient, course_id: int) -> None:
    """Ticks name rubric parts and their items once each; an unknown attempt is 404."""
    question_id = create(client, course_id, MULTI)["id"]
    attempt_id = attempt(client, question_id, choice("a", 2))["id"]
    cases = [
        (rubric("c", "made-up"), "unknown_rubric_items"),
        (rubric("c", "cut", "cut"), "duplicate_ticks"),
        (rubric("a"), "wrong_answer_type"),
        (rubric("zz"), "unknown_part"),
    ]
    for ticks, code in cases:
        result = tick(client, attempt_id, ticks)
        assert (result["status"], result["detail"]["code"]) == (422, code), ticks
    assert tick(client, attempt_id, rubric("c"), rubric("c", "cut"))["status"] == 422
    assert tick(client, 999, rubric("c"))["status"] == 404


def test_choose_k_counts_best_parts(client: TestClient, course_id: int) -> None:
    """With choose_k only the best k parts count, toward a maximum of the k largest parts."""
    body = {
        "prompt": "Choose 2 of 3.",
        "choose_k": 2,
        "parts": [CHOICE, NUMBER, {**RUBRIC, "id": "c"}],
    }
    question = create(client, course_id, body)
    assert (question["points"], question["choice_mode"]) == (10.0, "choose_k")
    submitted = attempt(client, question["id"], choice("a", 0), final("b", "9"))
    result = tick(client, submitted["id"], rubric("c", "cut", "light"))
    counted = {r["part_id"] for r in result["part_results"] if r["counted"]}
    assert (counted, result["earned_points"], result["correct"]) == ({"b", "c"}, 10.0, True)


def test_shared_stimuli_resolve_in_practice(client: TestClient, course_id: int) -> None:
    """A later question shows an earlier one's stimuli and may refer to them."""
    first = create(client, course_id, {**ONE_CHOICE, "stimuli": [GRAPH]})
    second = {
        "prompt": "Same graph.",
        "shared_stimulus_from_id": first["id"],
        "parts": [{**RUBRIC, "stimulus_refs": ["g"]}],
    }
    second_id = create(client, course_id, second)["id"]
    practice = client.get(f"/courses/{course_id}/practice").json()
    shown = {q["id"]: [s["id"] for s in q["stimuli"]] for q in practice}
    assert shown[second_id] == ["g"]
    assert client.delete(f"/questions/{first['id']}").status_code == 204
    detail = client.get(f"/questions/{second_id}").json()
    assert (detail["shared_stimulus_from_id"], [s["id"] for s in detail["stimuli"]]) == (
        None,
        ["g"],
    )
    [kept] = client.get(f"/courses/{course_id}/practice").json()
    refs = {ref for part in kept["parts"] for ref in part["stimulus_refs"]}
    assert refs <= {s["id"] for s in kept["stimuli"]} == {"g"}


def test_deleting_a_lecture_keeps_shared_stimuli(client: TestClient, course_id: int) -> None:
    """Questions outside a deleted lecture get copies of the stimuli they shared from it."""
    lecture_id = insert_lecture(client, course_id)
    source = {**ONE_CHOICE, "stimuli": [GRAPH], "lecture_id": lecture_id}
    first_id = create(client, course_id, source)["id"]
    sharing = {
        "prompt": "Same graph.",
        "shared_stimulus_from_id": first_id,
        "parts": [{**RUBRIC, "stimulus_refs": ["g"]}],
    }
    outside = create(client, course_id, sharing)["id"]
    inside = create(client, course_id, {**sharing, "lecture_id": lecture_id})["id"]
    assert client.delete(f"/lectures/{lecture_id}").status_code == 204
    assert client.get(f"/questions/{inside}").status_code == 404
    kept = client.get(f"/questions/{outside}").json()
    assert (kept["shared_stimulus_from_id"], [s["id"] for s in kept["stimuli"]]) == (None, ["g"])


def test_shared_stimuli_rules(client: TestClient, course_id: int) -> None:
    """Sharing is within one course, ids may not clash, and refs must still resolve."""
    other = client.post("/courses", json={"name": "B", "code": "B", "semester": "S"}).json()["id"]
    foreign = create(client, other, {**ONE_CHOICE, "stimuli": [GRAPH]})["id"]
    local = create(client, course_id, {**ONE_CHOICE, "stimuli": [GRAPH]})["id"]
    url = f"/courses/{course_id}/questions"
    cross = {**ONE_RUBRIC, "shared_stimulus_from_id": foreign}
    clash = {**ONE_RUBRIC, "shared_stimulus_from_id": local, "stimuli": [GRAPH]}
    unknown = {
        **ONE_RUBRIC,
        "shared_stimulus_from_id": local,
        "parts": [{**RUBRIC, "stimulus_refs": ["t"]}],
    }
    for body, reason in ((cross, "not part of course"), (clash, "already used"), (unknown, "t")):
        response = client.post(url, json=body)
        assert (response.status_code, reason in response.json()["detail"]) == (422, True)


def test_practice_serves_only_the_asked_questions(client: TestClient, course_id: int) -> None:
    """Asked ids limit the round, even to practiced questions; other courses' ids never leak in."""
    other = client.post("/courses", json={"name": "B", "code": "B", "semester": "S"}).json()["id"]
    foreign = create(client, other, ONE_CHOICE)["id"]
    asked = create(client, course_id, ONE_CHOICE)["id"]
    create(client, course_id, ONE_RUBRIC)
    attempt(client, asked, choice("a", 2))
    params = {"question_id": [asked, foreign, asked + 1000]}
    shown = client.get(f"/courses/{course_id}/practice", params=params).json()
    assert [question["id"] for question in shown] == [asked]


def test_practice_bounds_the_asked_question_ids(client: TestClient, course_id: int) -> None:
    """Ids below 1 and more ids than a round can hold are refused."""
    url = f"/courses/{course_id}/practice"
    too_many = list(range(1, PRACTICE_COUNT_MAX + 2))
    assert client.get(url, params={"question_id": 0}).status_code == 422
    assert client.get(url, params={"question_id": too_many}).status_code == 422
    assert client.get(url, params={"question_id": too_many[:-1]}).status_code == 200


def test_practice_is_empty_when_no_asked_question_is_in_the_course(
    client: TestClient, course_id: int
) -> None:
    """Only foreign or missing ids give an empty round, never the course's other questions."""
    other = client.post("/courses", json={"name": "B", "code": "B", "semester": "S"}).json()["id"]
    foreign = create(client, other, ONE_CHOICE)["id"]
    own = create(client, course_id, ONE_CHOICE)["id"]
    url = f"/courses/{course_id}/practice"
    for ids in ([foreign], [own + 1000], [foreign, own + 1000]):
        response = client.get(url, params={"question_id": ids})
        assert (response.status_code, response.json()) == (200, [])


def test_practice_serves_least_practiced_first(client: TestClient, course_id: int) -> None:
    """Questions with fewer attempts come first."""
    practiced = create(client, course_id, ONE_CHOICE)["id"]
    fresh = create(client, course_id, ONE_RUBRIC)["id"]
    attempt(client, practiced, choice("a", 2))
    for _ in range(5):  # random tie-breaking must never beat the attempt count
        ids = [q["id"] for q in client.get(f"/courses/{course_id}/practice").json()]
        assert ids == [fresh, practiced]


def test_practice_filters_and_count(client: TestClient, course_id: int) -> None:
    """Count limits the session; lecture and answer type filters narrow it."""
    lecture_id = insert_lecture(client, course_id)
    linked = create(client, course_id, {**ONE_CHOICE, "lecture_id": lecture_id})["id"]
    proof = create(client, course_id, ONE_RUBRIC)["id"]
    multi = create(client, course_id, MULTI)["id"]
    url = f"/courses/{course_id}/practice"

    def ids(**params: object) -> set[int]:
        """Ids of the practice questions for these query parameters."""
        return {q["id"] for q in client.get(url, params=params).json()}

    assert len(client.get(url, params={"count": 1}).json()) == 1
    assert ids(lecture_id=lecture_id) == {linked}
    assert ids(answer_type="rubric") == {proof, multi}
    assert ids(answer_type="final") == {multi}
    listed = client.get(f"/courses/{course_id}/questions", params={"answer_type": "choice"})
    assert {q["id"] for q in listed.json()} == {linked, multi}
    assert client.get(url, params={"count": 51}).status_code == 422
    assert client.get(url, params={"lecture_id": 999}).status_code == 404
    assert client.get(url, params={"answer_type": "essay"}).status_code == 422


def test_summary(client: TestClient, course_id: int) -> None:
    """Totals count questions, distinct attempted questions and accuracy."""
    url = f"/courses/{course_id}/practice/summary"
    assert client.get(url).json()["accuracy"] is None
    question_id = create(client, course_id, ONE_CHOICE)["id"]
    create(client, course_id, ONE_RUBRIC)
    attempt(client, question_id, choice("a", 2))
    attempt(client, question_id, choice("a", 0))
    assert client.get(url).json() == {
        "questions": 2,
        "attempted_questions": 1,
        "attempts": 2,
        "correct_attempts": 1,
        "accuracy": 0.5,
    }


def test_summary_of_one_lecture(client: TestClient, course_id: int) -> None:
    """A lecture's totals leave out the course's other questions, and need a lecture of it."""
    lecture_id = insert_lecture(client, course_id)
    linked = create(client, course_id, {**ONE_CHOICE, "lecture_id": lecture_id})["id"]
    attempt(client, create(client, course_id, ONE_RUBRIC)["id"], choice("a", 1))
    attempt(client, linked, choice("a", 2))
    url = f"/courses/{course_id}/practice/summary"
    summary = client.get(url, params={"lecture_id": lecture_id}).json()
    assert (summary["questions"], summary["attempts"]) == (1, 1)
    assert client.get(url, params={"lecture_id": 999}).status_code == 404


def test_deletes_cascade(client: TestClient, course_id: int) -> None:
    """Deleting a lecture removes its questions; deleting a question removes its attempts."""
    lecture_id = insert_lecture(client, course_id)
    linked = create(client, course_id, {**ONE_RUBRIC, "lecture_id": lecture_id})["id"]
    loose = create(client, course_id, ONE_CHOICE)["id"]
    attempt(client, loose, choice("a", 1))
    client.delete(f"/lectures/{lecture_id}")
    assert client.get(f"/questions/{linked}").status_code == 404
    assert client.delete(f"/questions/{loose}").status_code == 204
    assert client.get(f"/courses/{course_id}/practice/summary").json()["attempts"] == 0


def test_counts_per_lecture_and_answer_type(client: TestClient, course_id: int) -> None:
    """Counts match what each filter finds; a question of two types counts under both."""
    url = f"/courses/{course_id}/practice/counts"
    assert client.get(url).json() == []
    assert client.get("/courses/999/practice/counts").status_code == 404
    lecture_id = insert_lecture(client, course_id)
    create(client, course_id, {**ONE_CHOICE, "lecture_id": lecture_id})
    create(client, course_id, {**ONE_CHOICE, "lecture_id": lecture_id})
    create(client, course_id, MULTI)
    rows = {row["lecture_id"]: row for row in client.get(url).json()}
    assert rows[lecture_id]["questions"] == 2
    assert rows[lecture_id]["answer_types"] == {"choice": 2, "final": 0, "rubric": 0}
    assert rows[None]["questions"] == 1
    assert rows[None]["answer_types"] == {"choice": 1, "final": 1, "rubric": 1}


def test_practice_of_another_courses_lecture_is_404(client: TestClient, course_id: int) -> None:
    """A round on a lecture outside the course is not found, like generating practice for it."""
    other = client.post("/courses", json={"name": "B", "code": "B", "semester": "S"}).json()["id"]
    foreign = insert_lecture(client, other)
    response = client.get(f"/courses/{course_id}/practice", params={"lecture_id": foreign})
    assert response.status_code == 404


def test_grounding_beyond_the_largest_row_id_is_422(client: TestClient, course_id: int) -> None:
    """A lecture id SQLite cannot hold is refused before any query."""
    part = {**RUBRIC, "grounding": {"lecture_id": 2**63}}
    response = client.post(f"/courses/{course_id}/questions", json={**ONE_RUBRIC, "parts": [part]})
    assert response.status_code == 422
