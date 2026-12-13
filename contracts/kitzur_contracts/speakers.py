"""Hebrew speaker labels: how anonymized transcripts and model prompts name each role.

Developer note: the backend reads these labels in anonymized transcript files and writes them
when anonymizing; the AI service shows them to the model. Storage and the API use the
``SpeakerRole`` values; the frontend has its own display labels in its locale file.
"""

from kitzur_contracts.enums import SpeakerRole

SPEAKER_LABELS: dict[SpeakerRole, str] = {
    SpeakerRole.LECTURER: "מרצה",
    SpeakerRole.STUDENT: "סטודנט/ית",
    SpeakerRole.UNKNOWN: "לא ידוע",
}
