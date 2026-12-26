"""The AI service in capture mode: every request without a recording is written out to be answered.

Run by ``scripts/demo_content/record.sh`` with the ai-service environment. The run itself still
ends with the generated demo output, so one pass collects every request that can start.
"""

import json
import logging
import os
from pathlib import Path

import uvicorn
from app import lecture_prompts, recorded, recorded_files, summary_prompts
from app.main import app
from kitzur_contracts.lecture_analysis import (
    LectureTasksDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
)
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureTasksRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    SummaryOverviewRequest,
)
from kitzur_contracts.lecture_summary import ChunkSectionsDraft, SummaryOverviewDraft
from pydantic import BaseModel

PENDING_DIR = Path(os.environ["DEMO_PENDING_DIR"])
PORT = int(os.environ["DEMO_AI_PORT"])
JSON_INDENT = 2
# Lists the recordings this lecture used, so a reviewer can find them.
ANSWERS_FILE = PENDING_DIR / "answers.txt"

# What each agent is told, asked and must return, exactly as in a live run.
AGENTS = {
    RadarClassifyRequest: (
        lecture_prompts.RADAR_INSTRUCTIONS,
        lecture_prompts.radar_prompt,
        RadarClassifyDraft,
    ),
    LectureSummaryRequest: (
        summary_prompts.SUMMARY_INSTRUCTIONS,
        summary_prompts.summary_prompt,
        ChunkSectionsDraft,
    ),
    SummaryOverviewRequest: (
        summary_prompts.OVERVIEW_INSTRUCTIONS,
        summary_prompts.overview_prompt,
        SummaryOverviewDraft,
    ),
    LectureTasksRequest: (
        lecture_prompts.TASKS_INSTRUCTIONS,
        lecture_prompts.tasks_prompt,
        LectureTasksDraft,
    ),
    PracticeCardsRequest: (
        lecture_prompts.CARDS_INSTRUCTIONS,
        lecture_prompts.cards_prompt,
        PracticeCardsDraft,
    ),
}
REQUEST_TEXT = (
    "# INSTRUCTIONS\n{instructions}\n\n# OUTPUT JSON SCHEMA\n{schema}\n\n# INPUT\n{prompt}\n"
)

find_recording = recorded.find_recording


def capture(request: BaseModel) -> str | None:
    """Return the recording of a request, writing the request out when there is none."""
    found = find_recording(request)
    if found is not None:
        with ANSWERS_FILE.open("a", encoding="utf-8") as answers:
            answers.write(f"{recorded_files.recording_name(request)}\n")
    if found is None and type(request) in AGENTS:
        instructions, prompt, output = AGENTS[type(request)]
        path = PENDING_DIR / recorded_files.recording_name(request)
        path = path.with_suffix(".md")
        path.parent.mkdir(parents=True, exist_ok=True)
        schema = json.dumps(output.model_json_schema(), ensure_ascii=False, indent=JSON_INDENT)
        text = REQUEST_TEXT.format(instructions=instructions, schema=schema, prompt=prompt(request))
        path.write_text(text, encoding="utf-8")
    return found


if __name__ == "__main__":
    recorded.find_recording = capture
    logging.basicConfig(level=logging.WARNING)
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
