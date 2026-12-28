"""Size limits of the AI contract and the question model, shared so all sides check one bound.

Developer note: the excerpt and citation limits are token-cost controls (decisions log,
2026-12-08): ten excerpts of at most 2,000 characters and three short quotes keep one
answer cheap without losing grounding.
"""

# A chat question, not an essay: keeps the prompt and its cost small.
QUESTION_MAX = 500
# A segment reference is a short id, not text.
SEGMENT_REF_MAX = 20
# Long enough for "H:MM:SS" with room to spare.
SEGMENT_TIME_MAX = 20
# One excerpt of a lecture transcript (token-cost control above).
SEGMENT_TEXT_MAX = 2000
# Excerpts one request may carry (token-cost control above).
MAX_SEGMENTS = 10
# Quotes one answer may cite (token-cost control above).
MAX_CITATIONS = 3
# A citation is a short quote that can be found in the excerpt, not a paragraph or a single letter.
QUOTE_MAX = 120
QUOTE_MIN_WORDS = 2

# Question model v2 (stage 3.5). Sized for the Algorithms 1 exam: 4 questions of up to 8 parts,
# graphs of a dozen vertices, knapsack tables of about 10 x 10, a KMP string of 20 letters.
# The stem fits on a card; a long scenario belongs in a text stimulus.
QUESTION_PROMPT_MAX = 500
# A topic is a short heading, such as "Dynamic programming".
TOPIC_MAX = 80
# Ids are short slugs such as "q1", "a" or "s1".
SHORT_ID_MAX = 20
# A part label is a letter or short number such as "א" or "2.b".
PART_LABEL_MAX = 20
# A part prompt is a few sentences; a longer scenario belongs in a stimulus.
PART_PROMPT_MAX = 1500
# An explanation is a short worked reason, shown after answering.
EXPLANATION_MAX = 1500
# A full written proof or derivation fits on one exam page.
MODEL_SOLUTION_MAX = 3000
# A source quote is one or two sentences of a lecture.
SOURCE_QUOTE_MAX = 300
# A grounding quote is one or two sentences of a lecture.
GROUNDING_QUOTE_MAX = 300
# The longest real exam question has 8 parts; 12 leaves room.
MAX_PARTS = 12
# A part holds at most as many sub-parts as the longest real question.
MAX_SUB_PARTS = 8
# One answer per leaf part at most.
MAX_ANSWERS = MAX_PARTS * MAX_SUB_PARTS
# The exam's largest part is worth 30 points; 100 leaves room for a one-part question.
PART_POINTS_MAX = 100.0
# A choice needs two options to be a choice; six is more than any exam prints.
CHOICE_OPTIONS_MIN = 2
CHOICE_OPTIONS_MAX = 6
# An option is one line or a short formula.
OPTION_MAX = 300
# A rubric with more checkpoints than this is too fine to tick by hand.
RUBRIC_ITEMS_MAX = 8
# A rubric checkpoint is one sentence.
RUBRIC_TEXT_MAX = 300
# A question shows a few tables, graphs or texts, not a booklet.
MAX_STIMULI = 8
# A stimulus title is a caption line.
STIMULUS_TITLE_MAX = 200
# A scenario text fits on one exam page.
TEXT_STIMULUS_MAX = 3000
# Table sizes that still read on a phone and on a printed page.
TABLE_COLUMNS_MAX = 12
TABLE_ROWS_MAX = 30
TABLE_CELL_MAX = 100
CAPTION_MAX = 300
# Graph sizes that still draw legibly; the exam uses about a dozen vertices.
GRAPH_NODES_MAX = 30
GRAPH_EDGES_MAX = 100
# A node label is a name or a short phrase.
NODE_LABEL_MAX = 40
# An edge label is a number or a variable such as "X".
EDGE_WEIGHT_MAX = 20
# Graph coordinates are percentages of the drawing box, so a layout is independent of its size.
COORDINATE_MAX = 100.0
# An indexed string an exam can print on one line.
STRING_VALUE_MAX = 200
# A string label is a short name such as "P".
STRING_LABEL_MAX = 80
# A formula or a short derivation.
LATEX_MAX = 2000
# Final answer keys: a sequence, an edge list or a string an exam answer line holds.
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
# Exam rules are a short list of instructions printed on the cover.
TEMPLATE_RULES_MAX = 12
TEMPLATE_RULE_MAX = 300
# Room for long exams (see the section note above).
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
# A KMP prefix function has one entry per letter, and the key is a sequence of those entries.
SOLVER_KMP_PATTERN_MAX = SEQUENCE_ITEMS_MAX
# The variable edge is drawn next to the fixed ones, so together they fit one graph stimulus.
SOLVER_MST_FIXED_EDGES_MAX = GRAPH_EDGES_MAX - 1
# Keeps an edge weight finite and short enough to print as a graph edge label.
SOLVER_WEIGHT_MAX = 1_000_000
# Keeps a Huffman frequency finite and short enough to print in a table cell.
SOLVER_FREQUENCY_MAX = 1_000_000
# A tinier frequency prints as a long fixed-point string (1e-25) that overflows a table cell.
SOLVER_FREQUENCY_MIN = 1e-6
# A generated rubric part lists a few concrete checkpoints: fewer is vague, more is busywork.
EXAM_RUBRIC_ITEMS_MIN = 3
EXAM_RUBRIC_ITEMS_MAX = 5
# A warning names a few parts and a short reason; it is shown under the exam, not a report.
EXAM_WARNING_DETAIL_MAX = 500
# A lecture title as the backend stores it, sent with each excerpt for citations.
LECTURE_TITLE_MAX = 200
# One past exam page as a style example: enough to show tone, short enough to stay cheap.
PAST_EXAM_EXCERPT_MAX = 4000
# The previous attempt's verification errors, trimmed so a retry costs about what a first try does.
RETRY_FEEDBACK_MAX = 2000
# A shared question shows its parent's stimuli next to its own: at most twice one question's.
SOLVE_STIMULI_FACTOR = 2
SOLVE_STIMULI_MAX = SOLVE_STIMULI_FACTOR * MAX_STIMULI

# Course and material fields the AI requests carry, matching the backend tables.
# Course.name: long enough for a full Hebrew course title.
COURSE_NAME_MAX = 80
# Material.filename: a long uploaded file name with room to spare.
FILENAME_MAX = 200
# Plausible exam years (decisions log, 2026-12-15): catches a typo such as 226.
EXAM_YEAR_MIN = 2000
EXAM_YEAR_MAX = 2100
# The newest past exam sent for template extraction: an 18-page exam with worked solutions.
TEMPLATE_EXAM_TEXT_MAX = 60_000

# Search v2 (stage 3.8c): embedding and reranking calls the backend makes to the AI service.
# One backfill request: a whole lecture of about 100 chunks takes two calls, each one fast.
EMBED_BATCH_MAX = 64
# One text to embed: a chunk (about 1,000 characters) or one long segment, clipped by the caller.
EMBED_TEXT_MAX = 4000
# bge-m3 vectors have 1024 dimensions; the cap only rejects a broken response, not a new model.
EMBED_DIM_MAX = 4096
# A rerank query is a question or a mock exam topic with its patterns, clipped by the caller.
RERANK_QUERY_MAX = 2000
# Candidates one rerank call scores in one batched request: cheap and fast (one call, ~250 ms).
RERANK_DOCS_MAX = 30
# One candidate excerpt sent for scoring, clipped by the caller.
RERANK_DOC_MAX = 2000
# The model name echoed back, such as "baai/bge-m3" or "typesafe/jev-1.14".
RETRIEVAL_MODEL_MAX = 100

# Lecture pipeline (stage 3.10a): summary, exam-hint radar, and generated practice cards.
# A short paragraph overview of the lecture's main ideas.
SUMMARY_OVERVIEW_MAX = 1500
# Every chunk writes its own sections, so a long lecture reaches a few dozen topics.
SUMMARY_SECTIONS_MAX = 30
# One section heading in the lecture timeline.
SUMMARY_SECTION_TITLE_MAX = 160
# A section's "what" is one lead sentence and "why" one line; detail lives in the "how" bullets.
SUMMARY_WHAT_MAX = 300
SUMMARY_WHY_MAX = 400
# Steps in a section's "how" list; more than twelve is a transcript dump.
SUMMARY_HOW_MAX = 12
# One "how" step.
SUMMARY_HOW_ITEM_MAX = 400
# Each field of a worked example (problem, solution, takeaway).
SUMMARY_EXAMPLE_FIELD_MAX = 600
# A flow needs at least two steps to be a flow, and stays readable up to eight.
SUMMARY_FLOW_STEPS_MIN = 2
SUMMARY_FLOW_STEPS_MAX = 8
# One flow step is a short label; the flow's own label is one line.
SUMMARY_FLOW_STEP_MAX = 60
SUMMARY_FLOW_LABEL_MAX = 120
# Glossary of the lecture's terms, as in Kitzur.
GLOSSARY_TERMS_MAX = 40
GLOSSARY_TERM_MAX = 80
GLOSSARY_DEFINITION_MAX = 400
# Course logistics bullets (the Kitzur "admin" box): per chunk, and merged for the lecture.
CHUNK_ADMIN_MAX = 8
SUMMARY_ADMIN_MAX = 15
SUMMARY_ADMIN_ITEM_MAX = 300
# Real student questions with the lecturer's answer: per chunk, and kept for the lecture.
CHUNK_CLASS_QA_MAX = 6
CLASS_QA_MAX = 12
CLASS_QA_QUESTION_MAX = 300
CLASS_QA_ANSWER_MAX = 800
# Lecturer tips and warnings: flat per chunk, then grouped under a few short headings.
CHUNK_NOTES_MAX = 8
NOTE_ITEM_MAX = 300
NOTE_GROUPS_MAX = 6
NOTE_GROUP_ITEMS_MAX = 8
NOTE_HEADING_MAX = 80
# Click-to-reveal self-check questions written with the overview, as in Kitzur.
SELF_CHECK_MAX = 12
SELF_CHECK_QUESTION_MAX = 300
SELF_CHECK_ANSWER_MAX = 600
# Max regex-filtered candidate windows sent to the radar classifier per lecture.
RADAR_CANDIDATES_MAX = 40
# Segments in one merged candidate window (prev + matched + next).
RADAR_WINDOW_SEGMENTS_MAX = 5
# Max confirmed exam-hint radar hits per lecture.
RADAR_HITS_MAX = 30
# Short Hebrew explanation of why the lecturer flagged a radar moment.
RADAR_REASON_MAX = 300
# Top radar topics passed to mock exam generation as emphasis weights.
RADAR_TOPIC_HINTS_MAX = 10
# Sample lecturer quotes per radar topic hint.
RADAR_TOPIC_QUOTES_MAX = 3
# Segments sent to one lecture summary or practice-card AI call (long lectures chunk first).
LECTURE_CHUNK_SEGMENTS_MAX = 250
# Chunk summaries merged into one lecture summary for multi-hour transcripts.
SUMMARY_CHUNK_MAX = 12
# Max cards a student can request in one on-demand practice generation job.
PRACTICE_GENERATE_MAX = 20
# Course tasks extracted from one lecture: matches backend Task limits.
TASK_TITLE_MAX = 200
TASK_WEIGHT_PCT_MAX = 100
LECTURE_TASKS_MAX = 10

# The largest row id SQLite stores (signed 64-bit); a larger one is refused before any query.
ROW_ID_MAX = 2**63 - 1
