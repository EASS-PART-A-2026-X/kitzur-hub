"""Every validator message of the question contract, defined once.

Sentence case, no trailing period. Templates take named fields through ``str.format``.
"""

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
