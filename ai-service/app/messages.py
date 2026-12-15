"""Every failure message the AI service streams, defined once. Sentence case, no trailing period."""

RUN_FAILED = "Model run failed"
OUTPUT_VALIDATION_FAILED = "Model output validation failed"
UNUSABLE_RESPONSE = "Unusable model response"
NO_RESULT = "Run ended without a result"
NO_REQUEST = "Offline model called outside a request"
OPENROUTER_UNREACHABLE = "OpenRouter unreachable or failing"
OPENROUTER_BAD_REPLY = "OpenRouter reply broke its contract"
