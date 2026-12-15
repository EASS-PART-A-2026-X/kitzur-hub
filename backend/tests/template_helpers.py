"""Canned template extraction streams for backend tests."""

import json

from app.seed import ALG_TEMPLATE
from tests.fake_ai import ndjson

# The seeded Algorithms 1 template: 4 questions, 15 answerable parts, 105 points capped at 100.
SPEC = json.loads(ALG_TEMPLATE.read_text(encoding="utf-8"))
SPEC_QUESTIONS = 4
SPEC_PARTS = 15
SPEC_TOTAL = 105.0
STARTED = {"type": "started", "model": "test"}
RESULT = {"type": "result", "template": SPEC}
GOOD_TEMPLATE = ndjson(STARTED, {"type": "progress", "chars": 120}, RESULT)
VALIDATION_FAILED = ndjson(STARTED, {"type": "error", "detail": "x", "code": "validation"})
PROVIDER_FAILED = ndjson(STARTED, {"type": "error", "detail": "x", "code": "provider"})
