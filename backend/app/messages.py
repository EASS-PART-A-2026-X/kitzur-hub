"""Every error and exception message in the backend, defined once.

Sentence case, no trailing period. Templates take named fields through ``str.format``.
"""

NOT_FOUND = "{resource} {item_id} not found"
LECTURE_NOT_IN_COURSE = "Lecture {lecture_id} not found in course {course_id}"
LINKED_LECTURE_NOT_IN_COURSE = "Lecture {lecture_id} is not part of course {course_id}"
FILE_TOO_LARGE = "File is larger than {megabytes} MB"
TRANSCRIPT_DUPLICATE = "This transcript is already imported"
MATERIAL_DUPLICATE = "This document is already uploaded"
QUEUE_FULL = "Job queue is full, try again soon"
JOB_ACTIVE = "A question in this course is still in progress"
AI_UNAVAILABLE = "AI service unavailable"

# AI service client
AI_HEALTH_FAILED = "AI service health check failed: {error!r}"
AI_VALIDATION_FAILED = "AI service validation failed: {detail}"
AI_RUN_FAILED = "AI service run failed: {detail}"
AI_RETURNED_STATUS = "AI service returned {code}"
AI_UNREACHABLE = "AI service unreachable: {error!r}"
AI_EVENT_BROKE_CONTRACT = "AI service event broke the contract"
AI_STREAM_WITHOUT_RESULT = "AI service stream ended without a result"

# Transcript import (shown as 415/422 details)
TRANSCRIPT_FORMATS = "Supported formats: .md (Kitzur), .json (Zoom), .vtt, .txt"
NOT_UTF8 = "File is not UTF-8 text"
KITZUR_NO_BLOCKS = "No '**[HH:MM:SS] name:** text' blocks found"
TRANSCRIPT_EMPTY = "The file contains no transcript text"
TRANSCRIPT_TOO_LONG = "Transcript is longer than {limit} characters"
INVALID_TIMESTAMP = "Invalid timestamp: {value!r}"
VTT_NO_HEADER = "Missing WEBVTT header"
VTT_NO_CUES = "No cues found"
INVALID_JSON = "Invalid JSON: {reason}"
ZOOM_NO_TRANSCRIPT = "JSON has no result.transcriptList"

# Job payloads and models (shown in 422 validation errors)
SUPPORTED_ANSWER_SHAPE = "A supported answer has text, citations and no general answer"
UNSUPPORTED_ANSWER_SHAPE = "An unsupported answer has only a general answer"
UNSAVED_ROW = "{what} has no id; flush it first"
NAIVE_DATETIME = "UTCDateTime requires a timezone-aware datetime"
FIELD_NOT_NULL = "{name} cannot be null"

# Course materials (shown as 415/422 details)
PDF_PASSWORD = "The PDF is password protected"
PDF_UNREADABLE = "The PDF cannot be read: {reason}"
PDF_NO_TEXT = "The PDF has no text layer (scanned?). Upload a text PDF or a .txt file"
FILE_EMPTY = "The file is empty"
MATERIAL_FORMATS = "Supported formats: .pdf, .txt, .md"
MATERIAL_TOO_LONG = "Text is longer than {limit} characters"

# Job queue internals (logged, not shown to users)
QUEUE_FULL_INTERNAL = "Job queue is full"
COURSE_JOB_ACTIVE = "Course {course_id} already has an active {kind} job"
CLAIMED_ROW_UNSAVED = "Claimed job row has no id or start time"
LEASE_LOST = "Lost lease on job {job_id}"

# Job pipelines (stored as the failed job's error)
JOB_TIMED_OUT = "Job timed out"
AI_UNAVAILABLE = "AI service unavailable"
AI_INVALID_OUTPUT = "AI service returned invalid output"
AI_NO_RESULT = "AI stream ended without a result"
GENERAL_FALLBACK_EMPTY = "General fallback returned no text"
QUESTION_JOB_NO_COURSE = "Lecture question job has no course"
UNSUPPORTED_NO_FALLBACK = "Unsupported answer missing general fallback"
SUPPORTED_NEEDS_CITATIONS = "Supported answer needs text and 1 to {limit} citations"
UNKNOWN_SEGMENT = "Citation references unknown segment {ref!r}"
NO_GROUNDED_QUOTE = "No citation quote appears in its excerpt"

# Practice questions and graded attempts (shown as 422 details)
SHARED_QUESTION_NOT_IN_COURSE = "Question {question_id} is not part of course {course_id}"
SHARED_STIMULUS_CLASH = "Stimulus ids {ids} are already used by the shared question"
DUPLICATE_ANSWERS = "Each part is answered once: {ids}"
UNKNOWN_PART = "Question has no answerable part {part_id!r}"
WRONG_ANSWER_TYPE = "Part {part_id!r} is answered as {expected}, not {got}"
CHOICE_OUT_OF_RANGE = "Part {part_id!r} has no option {index}"
NUMBER_INVALID = "Part {part_id!r} expects a finite number, got {value!r}"
SEQUENCE_EMPTY = "Part {part_id!r} expects at least one item"
EDGE_INVALID = "Part {part_id!r} expects edges like A-B or (A,B), got {value!r}"
UNKNOWN_RUBRIC_ITEMS = "Part {part_id!r} has no rubric items {ids}"
DUPLICATE_TICKS = "Part {part_id!r} ticks a rubric item twice"
