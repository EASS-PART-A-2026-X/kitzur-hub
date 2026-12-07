"""Pydantic AI agents. The model comes from ``AI_MODEL``."""

import os

from pydantic_ai import Agent

# "test" = the built-in TestModel: no network, no key, no cost. A real run uses a
# provider-prefixed name, e.g. "openrouter:z-ai/glm-5.3-flash" with OPENROUTER_API_KEY set.
AI_MODEL = os.getenv("AI_MODEL", "test")

# The backend labels this answer as "not from the lectures" and never attaches citations.
general_agent = Agent(
    AI_MODEL,
    output_type=str,
    instructions=(
        "ענה בעברית, בקצרה (עד ארבעה משפטים), על שאלה של סטודנט. "
        "התשובה היא ידע כללי ולא ציטוט של המרצה, לכן אל תייחס אותה להרצאות."
    ),
    # Resolve the model at the first run, so a missing key never breaks imports or tests.
    defer_model_check=True,
)
