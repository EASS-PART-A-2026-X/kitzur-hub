"""Request bodies shared by the question route and grading tests."""

CHOICE = {
    "id": "a",
    "label": "א",
    "points": 4,
    "answer_type": "choice",
    "options": ["200", "201", "204", "404"],
    "correct_index": 2,
    "explanation": "204 No Content: nothing to return.",
}
NUMBER = {
    "id": "b",
    "label": "ב",
    "points": 6,
    "answer_type": "final",
    "final_format": "number",
    "final_key": {"format": "number", "value": 9, "tolerance": 0.5},
    "explanation": "Items 2 and 3.",
}
RUBRIC = {
    "id": "c",
    "label": "ג",
    "points": 4,
    "answer_type": "rubric",
    "model_solution": "By the cut property.",
    "rubric": [
        {"id": "cut", "text": "Names a cut", "points": 1},
        {"id": "light", "text": "Shows the edge is lightest", "points": 3},
    ],
}
GRAPH = {
    "kind": "graph",
    "id": "g",
    "title": "G",
    "nodes": [{"id": "A", "label": "A"}, {"id": "B", "label": "B"}],
    "edges": [{"source": "A", "target": "B", "weight": "X"}],
}
TABLE = {"kind": "table", "id": "t", "title": "Items", "headers": ["w", "v"], "rows": [["1", "2"]]}

ONE_CHOICE = {"prompt": "Which status code does a successful DELETE return?", "parts": [CHOICE]}
ONE_RUBRIC = {"prompt": "Prove the edge is in every MST.", "parts": [RUBRIC]}
MULTI = {
    "prompt": "Knapsack with W = 7.",
    "topic": "Dynamic programming",
    "stimuli": [TABLE, GRAPH],
    "parts": [
        {**CHOICE, "stimulus_refs": ["t"]},
        {
            "id": "q",
            "label": "ד",
            "points": 10,
            "sub_parts": [{**NUMBER, "stimulus_refs": ["t"]}, {**RUBRIC, "stimulus_refs": ["g"]}],
        },
    ],
}


def choice(part_id: str, index: int) -> dict:
    """A choice answer."""
    return {"answer_type": "choice", "part_id": part_id, "chosen_index": index}


def final(part_id: str, value: str) -> dict:
    """A final answer."""
    return {"answer_type": "final", "part_id": part_id, "value": value}


def rubric(part_id: str, *ticked: str) -> dict:
    """A rubric answer."""
    return {"answer_type": "rubric", "part_id": part_id, "ticked": list(ticked)}
