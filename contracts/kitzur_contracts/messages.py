"""Every validator message of the question contract, defined once.

Sentence case, no trailing period. Templates take named fields through ``str.format``.
"""

# Joins the ids a message lists.
LIST_SEPARATOR = ", "

DUPLICATE_IDS = "{what} ids must be unique: {ids}"
UNKNOWN_EDGE_NODE = "Edge {source}-{target} names a node that is not in the graph"
SELF_LOOP = "Edge {node}-{node} is a self-loop, which the drawing cannot show"
TABLE_ROW_WIDTH = "Every table row needs {count} cells, one per header"
CHOICE_NEEDS = "A choice part needs {low} to {high} distinct options and a correct_index in range"
FINAL_NEEDS = "A final part needs a final_format and a final_key of that format"
RUBRIC_NEEDS = "A rubric part needs a model_solution and rubric items worth its points"
FIELDS_NOT_FOR_TYPE = "Fields {fields} do not belong to a {answer_type} part"
CONTAINER_NO_ANSWER = "A part with sub_parts has no answer fields of its own"
CONTAINER_POINTS = "A part's points must equal the sum of its sub_parts ({total})"
SUB_PART_DEPTH = "Sub-parts cannot have sub-parts of their own"
LEAF_NEEDS_TYPE = "A part without sub_parts needs an answer_type"
CHOOSE_K_RANGE = "choose_k must be between 1 and {high}, so at least one part is left out"
UNKNOWN_STIMULUS_REFS = "Parts refer to stimuli the question does not have: {refs}"
FINAL_FORMAT_ONLY_FINAL = "A final part needs a final_format, and only a final part has one"
SOLVER_NEEDS = "Solver {solver} needs a final part with final_format {final_format}"
SHARED_STIMULUS_ORDER = "Question {question_id} shares stimuli with {ref}, which is not earlier"
CAP_ABOVE_TOTAL = "cap_points {cap} is above the template's total points {total}"
STIMULUS_ID_CLASH = "Ids {ids} are used by both stimuli and solver_bundles"
TOO_MANY_STIMULI = "A question has at most {limit} stimuli and solver bundles, got {count}"
PART_SOLVER_NOT_LEAF = "part_solvers names {ids}, which are not answerable parts"
PART_SOLVER_UNKNOWN_BUNDLE = "part_solvers points at {ids}, which are not in solver_bundles"
SOLVED_ANSWER_SHAPE = "A choice answer has only chosen_index, a final answer only final_key"
TARGET_PARTS_UNKNOWN = "target_part_ids names {ids}, which are not parts of the question"
TARGET_PARTS_NOT_SOLVABLE = "target_part_ids names {ids}, which are not choice or final leaf parts"
TOO_MANY_GRAPH_EDGES = "A graph has at most {limit} edges, got {count}"
EMBED_DISABLED_HAS_VECTORS = "A disabled embedding response carries no vectors"
EMBED_ENABLED_NEEDS_VECTORS = "An enabled embedding response needs non-empty vectors of one size"
RERANK_DISABLED_HAS_SCORES = "A disabled rerank response carries no scores"
RERANK_ENABLED_NEEDS_SCORES = "An enabled rerank response needs at least one score"
LECTURE_CARD_PART_SHAPE = (
    "A generated practice card must have one leaf choice or rubric part without sub_parts"
)
SUMMARY_REQUEST_MODE = (
    "A lecture summary request needs either segments or chunk_summaries, not both or neither"
)
