"""Every error message the HTTP layer sends, defined once.

Sentence case, no trailing period. Templates take named fields through ``str.format``.
"""

NOT_FOUND = "{resource} {item_id} not found"
LECTURE_NOT_IN_COURSE = "Lecture {lecture_id} not found in course {course_id}"
LINKED_LECTURE_NOT_IN_COURSE = "Lecture {lecture_id} is not part of course {course_id}"
FILE_TOO_LARGE = "File is larger than {megabytes} MB"
TRANSCRIPT_DUPLICATE = "This transcript is already imported"
MATERIAL_DUPLICATE = "This document is already uploaded"
MCQ_EXPECTS_CHOSEN_INDEX = "Multiple choice expects chosen_index only"
FLASHCARD_EXPECTS_KNEW = "A flashcard expects knew only"
QUEUE_FULL = "Job queue is full, try again soon"
JOB_ACTIVE = "A question in this course is still in progress"
AI_UNAVAILABLE = "AI service unavailable"
