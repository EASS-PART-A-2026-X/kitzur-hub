"""Model-facing texts. Every word the model reads is defined here, not in agent or endpoint code."""

from kitzur_contracts.enums import SpeakerRole

# Hebrew label the model sees for each speaker role in an excerpt line.
SPEAKER_LABELS: dict[SpeakerRole, str] = {
    SpeakerRole.LECTURER: "מרצה",
    SpeakerRole.STUDENT: "סטודנט/ית",
    SpeakerRole.UNKNOWN: "לא ידוע",
}
