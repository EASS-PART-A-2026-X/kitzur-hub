"""The fields that hold an answer key, and a search for them at any depth of a response."""

# Fields that hold a key; none may reach a student before the attempt is submitted.
KEY_FIELDS = frozenset({"correct_index", "final_key", "model_solution", "rubric", "explanation"})


def field_names(value: object) -> set[str]:
    """Return every object key anywhere in a JSON value."""
    if isinstance(value, dict):
        return set(value).union(*(field_names(v) for v in value.values()))
    if isinstance(value, list):
        return set().union(*(field_names(v) for v in value))
    return set()
