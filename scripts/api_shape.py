"""Print one API schema or route from ``frontend/openapi.json``, in a few short lines.

Agents and people need one model's fields or one route's request and response far more often
than the whole 290 KB OpenAPI file or the generated ``schema.d.ts``. This prints just that:

    uv run --project backend python scripts/api_shape.py CoursePublic
    uv run --project backend python scripts/api_shape.py /courses/{course_id}/ask
    uv run --project backend python scripts/api_shape.py ask          # names that contain "ask"

A schema prints one line per field (``name: type``, ``?`` when optional, limits in brackets).
A path prints one line per method with its parameters, body and success response. Anything
else lists the schema and path names that contain the text. Exit code 1 when nothing matches.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OPENAPI = ROOT / "frontend" / "openapi.json"
REF_PREFIX = "#/components/schemas/"
# OpenAPI keywords this script reads.
REF = "$ref"
ENUM = "enum"
TYPE = "type"
ITEMS = "items"
PROPERTIES = "properties"
EXTRA = "additionalProperties"
ARRAY = "array"
OBJECT = "object"
UNIONS = ("anyOf", "oneOf")
ANY = "any"
PATH_START = "/"
# Field limits worth showing next to a type, in the order they are printed.
LIMITS = ("minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems")
SUCCESS = ("200", "201", "202", "204")
JSON_MEDIA = "application/json"
NO_MATCH = 1
USAGE = 2
# Keeps a list of near matches short enough to read at a glance.
MATCH_LIMIT = 30


def type_of(schema: dict) -> str:
    """Describe a JSON schema as a short type expression.

    Args:
        schema: One OpenAPI schema object.

    Returns:
        A type such as ``int``, ``list[TaskPublic]`` or ``str | null``.
    """
    if REF in schema:
        return schema[REF].removeprefix(REF_PREFIX)
    for key in UNIONS:
        if key in schema:
            return " | ".join(type_of(option) for option in schema[key])
    if ENUM in schema:
        return " | ".join(json.dumps(value, ensure_ascii=False) for value in schema[ENUM])
    kind = schema.get(TYPE, ANY)
    if kind == ARRAY:
        return f"list[{type_of(schema.get(ITEMS, {}))}]"
    if kind == OBJECT and EXTRA in schema:
        return f"dict[str, {type_of(schema[EXTRA])}]"
    return str(kind)


def limits_of(schema: dict) -> str:
    """Return a field's limits in brackets, or an empty string when it has none.

    Args:
        schema: One field's schema.

    Returns:
        For example `` [minLength=1, maxLength=80]``.
    """
    found = [f"{key}={schema[key]}" for key in LIMITS if key in schema]
    return f" [{', '.join(found)}]" if found else ""


def schema_lines(name: str, schema: dict) -> list[str]:
    """Render one component schema as one line per field.

    Args:
        name: Schema name.
        schema: Its OpenAPI object.

    Returns:
        A header line, then one indented line per field.
    """
    if PROPERTIES not in schema:
        return [f"{name} = {type_of(schema)}"]
    required = set(schema.get("required", []))
    lines = [f"{name}:"]
    for field, spec in schema[PROPERTIES].items():
        optional = "" if field in required else "?"
        lines.append(f"  {field}{optional}: {type_of(spec)}{limits_of(spec)}")
    return lines


def body_of(content: dict | None) -> str:
    """Name the JSON or form body of a request or response.

    Args:
        content: The ``content`` object, or None.

    Returns:
        The body's type, or ``-`` when there is none.
    """
    if not content:
        return "-"
    media = content.get(JSON_MEDIA) or next(iter(content.values()))
    return type_of(media.get("schema", {}))


def path_lines(path: str, item: dict) -> list[str]:
    """Render one route as one line per method.

    Args:
        path: The route path.
        item: Its OpenAPI path item.

    Returns:
        One line per method: parameters, body and success response.
    """
    lines = []
    for method, operation in item.items():
        params = ", ".join(
            f"{p['name']}({p['in']}): {type_of(p.get('schema', {}))}"
            for p in operation.get("parameters", [])
        )
        body = body_of(operation.get("requestBody", {}).get("content"))
        responses = operation.get("responses", {})
        code = next((c for c in SUCCESS if c in responses), "")
        result = body_of(responses.get(code, {}).get("content")) if code else "-"
        lines.append(f"{method.upper()} {path} ({params}) body={body} -> {code} {result}")
    return lines


def describe(spec: dict, query: str) -> list[str]:
    """Answer one query: an exact schema, an exact path, or the names that contain it.

    Args:
        spec: The parsed OpenAPI document.
        query: A schema name, a path, or part of either.

    Returns:
        Lines to print; empty when nothing matches.
    """
    schemas = spec.get("components", {}).get("schemas", {})
    paths = spec.get("paths", {})
    if query in schemas:
        return schema_lines(query, schemas[query])
    if query.startswith(PATH_START) and query in paths:
        return path_lines(query, paths[query])
    needle = query.lower()
    names = [n for n in schemas if needle in n.lower()] + [p for p in paths if needle in p.lower()]
    return names[:MATCH_LIMIT]


def main(argv: list[str]) -> int:
    """Print the answer for each query given on the command line.

    Args:
        argv: Command-line arguments after the program name.

    Returns:
        0 when every query matched, 1 when one did not, 2 without arguments.
    """
    if not argv:
        print(__doc__)
        return USAGE
    spec = json.loads(OPENAPI.read_text(encoding="utf-8"))
    status = 0
    for query in argv:
        lines = describe(spec, query)
        if not lines:
            print(f"{query}: no schema or path matches")
            status = NO_MATCH
        print("\n".join(lines))
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
