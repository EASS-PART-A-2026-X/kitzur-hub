"""Size limits of the AI contract and the question model, shared so all sides check one bound.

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

# Question model v2 (stage 3.5). Sized for the Algorithms 1 exam: 4 questions of up to 8 parts,
# graphs of a dozen vertices, knapsack tables of about 10 x 10, a KMP string of 20 letters.
# The stem fits on a card; a long scenario belongs in a text stimulus.
QUESTION_PROMPT_MAX = 500
TOPIC_MAX = 80
SHORT_ID_MAX = 20
PART_LABEL_MAX = 20
PART_PROMPT_MAX = 1500
EXPLANATION_MAX = 1500
MODEL_SOLUTION_MAX = 3000
SOURCE_QUOTE_MAX = 300
GROUNDING_QUOTE_MAX = 300
MAX_PARTS = 12
MAX_SUB_PARTS = 8
# One answer per leaf part at most.
MAX_ANSWERS = MAX_PARTS * MAX_SUB_PARTS
# The exam's largest part is worth 30 points; 100 leaves room for a one-part question.
PART_POINTS_MAX = 100.0
CHOICE_OPTIONS_MIN = 2
CHOICE_OPTIONS_MAX = 6
OPTION_MAX = 300
RUBRIC_ITEMS_MAX = 8
RUBRIC_TEXT_MAX = 300
MAX_STIMULI = 8
STIMULUS_TITLE_MAX = 200
TEXT_STIMULUS_MAX = 3000
TABLE_COLUMNS_MAX = 12
TABLE_ROWS_MAX = 30
TABLE_CELL_MAX = 100
CAPTION_MAX = 300
GRAPH_NODES_MAX = 30
GRAPH_EDGES_MAX = 100
NODE_LABEL_MAX = 40
EDGE_WEIGHT_MAX = 20
# Graph coordinates are percentages of the drawing box, so a layout is independent of its size.
COORDINATE_MAX = 100.0
STRING_VALUE_MAX = 200
STRING_LABEL_MAX = 80
LATEX_MAX = 2000
SEQUENCE_ITEMS_MAX = 50
SEQUENCE_ITEM_MAX = 40
EDGE_LIST_MAX = 100
EXACT_STRING_MAX = 200
# A typed final answer: room for an edge list of 100 short pairs.
FINAL_ANSWER_MAX = 1000

# Exam templates (stage 3.7). A real exam has 4 questions; 12 leaves room for long exams.
TEMPLATE_PATTERN_MAX = 300
# Shortest quiz and longest exam session the template editor accepts, in minutes.
TEMPLATE_DURATION_MIN = 15
TEMPLATE_DURATION_MAX = 360
TEMPLATE_RULES_MAX = 12
TEMPLATE_RULE_MAX = 300
TEMPLATE_QUESTIONS_MAX = 12
# The newest past exam plus two older ones (weights 1.0, 0.5, 0.25).
TEMPLATE_EXTRACT_MAX_EXAMS = 3

# Mock exams (stage 3.8a). A solver input is bounded by the stimulus the backend builds from it
# (one table row per item or symbol, one graph node per vertex), so every valid input draws.
# A knapsack capacity an exam table can be filled for by hand; far below the solver's own cap.
SOLVER_CAPACITY_MAX = 1000
# An item weight or value short enough to read in a table cell.
SOLVER_ITEM_NUMBER_MAX = 10_000
# Huffman coding needs two symbols to build a tree with any code at all.
HUFFMAN_SYMBOLS_MIN = 2
EXAM_WARNING_DETAIL_MAX = 500
LECTURE_TITLE_MAX = 200
# One past exam page as a style example: enough to show tone, short enough to stay cheap.
PAST_EXAM_EXCERPT_MAX = 4000
RETRY_FEEDBACK_MAX = 2000
# A shared question shows its parent's stimuli next to its own.
SOLVE_STIMULI_MAX = 2 * MAX_STIMULI
