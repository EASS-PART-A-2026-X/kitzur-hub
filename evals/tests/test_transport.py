"""Replay and record transports, driven by the backend's real ``AIClient``."""

import hashlib
import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from app.ai_client import AIClient
from kitzur_contracts.ai_stream import LectureResult, LectureSegmentInput
from kitzur_contracts.enums import SpeakerRole

from evals.transport import CaseKey, RecordingTransport, ReplayError, ReplayTransport
from evals.types import Recording, SuiteName

BASE_URL = "http://ai.test"
KEY = CaseKey(SuiteName.ASK, "case_one")
SEGMENTS = [LectureSegmentInput(ref="S1", time="00:10", speaker=SpeakerRole.LECTURER, text="BFS")]
ANSWER = "BFS סורק לפי שכבות."
STREAM = [
    {"type": "started", "model": "test"},
    {"type": "progress", "chars": 20},
    {
        "type": "result",
        "supported": True,
        "answer": ANSWER,
        "citations": [{"segment_ref": "S1", "quote": "BFS"}],
        "general_answer": None,
    },
    # After the result: the backend stops reading here, the recording must still keep it.
    {"type": "progress", "chars": 99},
]


def _lines() -> Iterator[bytes]:
    """Stream the NDJSON reply one line per chunk, like a live model."""
    for event in STREAM:
        yield (json.dumps(event, ensure_ascii=False) + "\n").encode()


def _service(request: httpx.Request) -> httpx.Response:
    """A fake AI service: JSON for search calls, a streamed NDJSON answer for questions."""
    if request.url.path == "/health":
        return httpx.Response(200, json={"status": "ok"})
    if request.url.path == "/embeddings":
        return httpx.Response(200, json={"enabled": True, "model": "m", "vectors": [[0.5, 0.5]]})
    if request.url.path == "/rerank":
        return httpx.Response(200, json={"enabled": True, "model": "r", "scores": [0.9]})
    return httpx.Response(200, headers={"content-type": "application/x-ndjson"}, content=_lines())


def _exercise(transport: httpx.BaseTransport) -> tuple[list[float], list[float], LectureResult]:
    """Make one call of each kind through a real ``AIClient``; return what it read."""
    client = AIClient(base_url=BASE_URL, transport=transport)
    try:
        client.health()
        vectors = client.embed_texts(["מה זה BFS?"]).vectors[0]
        scores = client.rerank_documents("מה זה BFS?", ["BFS"]).scores
        events = list(client.stream_lecture_answer("מה זה BFS?", SEGMENTS))
    finally:
        client.close()
    result = events[-1]
    assert isinstance(result, LectureResult)
    return vectors, scores, result


def _record(root: Path) -> Recording:
    """Record one session against the fake service and return the saved recording."""
    recorder = RecordingTransport(KEY, "test-model", root, httpx.MockTransport(_service))
    _exercise(recorder)
    recorder.finish(completed=True)
    return Recording.model_validate_json(KEY.path(root).read_text("utf-8"))


def test_recording_captures_json_and_streamed_replies(tmp_path: Path) -> None:
    """Every call is kept in order with status, type and the whole body, health excluded."""
    recording = _record(tmp_path)

    assert recording.model == "test-model" and recording.case_id == "case_one"
    assert [(c.method, c.path) for c in recording.calls] == [
        ("POST", "/embeddings"),
        ("POST", "/rerank"),
        ("POST", "/answer/lecture"),
    ]
    answer = recording.calls[-1]
    assert answer.status == 200 and answer.content_type == "application/x-ndjson"
    assert [json.loads(line) for line in answer.body_lines if line] == STREAM


def test_recording_hashes_the_request_body(tmp_path: Path) -> None:
    """The stored hash is the SHA-256 of the exact JSON the backend sent."""
    recorder = RecordingTransport(KEY, "m", None, httpx.MockTransport(_service))
    _exercise(recorder)
    recorder.finish(completed=True)

    first = recorder.recording().calls[0]
    assert first.request_sha256 == hashlib.sha256(recorder.sent[0].content).hexdigest()
    assert not KEY.path(tmp_path).exists()


def test_replay_round_trips_through_the_real_client(tmp_path: Path) -> None:
    """A replay gives the client exactly what the live service gave it."""
    _record(tmp_path)
    live = _exercise(httpx.MockTransport(_service))

    replay = ReplayTransport.load(KEY, tmp_path)
    replayed = _exercise(replay)
    replay.finish(completed=True)

    assert replayed == live
    assert replayed[2].answer == ANSWER
    assert [request.url.path for request in replay.sent][-1] == "/answer/lecture"


def test_replay_fails_loudly_on_a_different_call(tmp_path: Path) -> None:
    """A call the recording does not expect raises ``ReplayError``, not an AI outage."""
    _record(tmp_path)
    client = AIClient(base_url=BASE_URL, transport=ReplayTransport.load(KEY, tmp_path))

    with pytest.raises(
        ReplayError, match="expected POST /embeddings, the pipeline sent POST /rerank"
    ):
        client.rerank_documents("q", ["d"])


def test_missing_recording_fails_loudly(tmp_path: Path) -> None:
    """A case without a recording names the file and how to make it."""
    with pytest.raises(ReplayError, match=r"No recording for ask/case_one.*--mode live --record"):
        ReplayTransport.load(KEY, tmp_path)


def test_replay_fails_when_the_pipeline_makes_extra_calls(tmp_path: Path) -> None:
    """One call more than recorded is a stale recording."""
    _record(tmp_path)
    replay = ReplayTransport.load(KEY, tmp_path)
    _exercise(replay)
    client = AIClient(base_url=BASE_URL, transport=replay)

    with pytest.raises(ReplayError, match="has 3 calls"):
        client.embed_texts(["again"])


def test_replay_fails_when_recorded_calls_are_left_over(tmp_path: Path) -> None:
    """A completed run that skipped recorded calls is stale too; a failed run is not judged."""
    _record(tmp_path)
    replay = ReplayTransport.load(KEY, tmp_path)
    AIClient(base_url=BASE_URL, transport=replay).embed_texts(["מה זה BFS?"])

    replay.finish(completed=False)
    with pytest.raises(ReplayError, match="2 unused calls"):
        replay.finish(completed=True)
