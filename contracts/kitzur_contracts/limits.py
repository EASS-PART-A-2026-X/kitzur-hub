"""Size limits of the AI contract, shared so both sides validate the same bounds.

Developer note: the excerpt and citation limits are token-cost controls (decisions log,
2026-12-08): five excerpts of at most 2,000 characters and three short quotes keep one
answer cheap without losing grounding.
"""

QUESTION_MAX = 500
SEGMENT_REF_MAX = 20
# Long enough for "H:MM:SS" with room to spare.
SEGMENT_TIME_MAX = 20
SEGMENT_TEXT_MAX = 2000
MAX_SEGMENTS = 10
MAX_CITATIONS = 3
QUOTE_MAX = 120
