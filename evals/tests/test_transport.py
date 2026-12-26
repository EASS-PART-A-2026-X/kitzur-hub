"""Replay and record transports, driven by the backend's real ``AIClient``."""

import gzip
import hashlib
import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from app.ai_client import AIClient
from kitzur_contracts.ai_stream import LectureResult, LectureSegmentInput
from kitzur_contracts.enums import SpeakerRole

from evals.recording_files import EM_DASH, RecordingKey, RecordingMissing, read_recording
from evals.replay import ReplayError, ReplayTransport
from evals.transport import RecordingNotSaved, RecordingTransport
from evals.types import UTF8, Recording, SuiteName

BASE_URL = "http://ai.test"
KEY = RecordingKey(SuiteName.ASK, "case_one")
SEGMENTS = [LectureSegmentInput(ref="S1", time="00:10", speaker=SpeakerRole.LECTURER, text="BFS")]
ANSWER = f"BFS סורק לפי שכבות {EM_DASH} רמה אחר רמה."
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
    return read_recording(KEY, root)


def test_recording_captures_json_and_streamed_replies(tmp_path: Path) -> None:
    """Every call is kept in order with status, type and the whole body, health excluded."""
    recording = _record(tmp_path)

    assert recording.model == "test-model"
    assert (recording.folder, recording.name) == (SuiteName.ASK, "case_one")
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
    """A call with no unused recording on its endpoint raises ``ReplayError``, not an outage."""
    _record(tmp_path)
    client = AIClient(base_url=BASE_URL, transport=ReplayTransport.load(KEY, tmp_path))
    client.rerank_documents("q", ["d"])

    with pytest.raises(
        ReplayError, match="expected POST /embeddings, the pipeline sent POST /rerank"
    ):
        client.rerank_documents("q", ["d"])


def test_missing_recording_fails_loudly(tmp_path: Path) -> None:
    """A case without a recording names the file and how to make it."""
    with pytest.raises(
        RecordingMissing, match=r"No recording for ask/case_one.*--mode live --record"
    ):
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


def test_em_dash_is_stored_escaped_and_replayed_exactly(tmp_path: Path) -> None:
    """The file holds no raw em dash, and the replayed answer has the exact character back."""
    _record(tmp_path)

    assert EM_DASH not in KEY.path(tmp_path).read_text(UTF8)
    replayed = _exercise(ReplayTransport.load(KEY, tmp_path))
    assert replayed[2].answer == ANSWER


def test_compressed_recording_round_trips(tmp_path: Path) -> None:
    """A gzipped key writes a gzip file that replays like the plain one."""
    key = RecordingKey("embeddings", "course", compressed=True)
    recorder = RecordingTransport(key, "m", tmp_path, httpx.MockTransport(_service))
    _exercise(recorder)
    recorder.finish(completed=True)

    path = key.path(tmp_path)
    assert path.name == "course.json.gz"
    assert Recording.model_validate_json(gzip.decompress(path.read_bytes())).name == "course"
    assert _exercise(ReplayTransport.load(key, tmp_path))[2].answer == ANSWER


class _Inner(httpx.MockTransport):
    """A fake AI service transport that remembers whether it was closed."""

    closed = False

    def close(self) -> None:
        """Remember the close."""
        self.closed = True


def _timeout(request: httpx.Request) -> httpx.Response:
    """A call that times out in transit."""
    raise httpx.ReadTimeout("slow", request=request)


def test_failed_call_keeps_the_committed_recording(tmp_path: Path) -> None:
    """A call that breaks in transit never overwrites the file, and the pool is still closed."""
    path = KEY.path(tmp_path)
    path.parent.mkdir(parents=True)
    path.write_text("committed", UTF8)
    inner = _Inner(_timeout)
    recorder = RecordingTransport(KEY, "m", tmp_path, inner)

    with pytest.raises(httpx.ReadTimeout):
        httpx.Client(transport=recorder).post(f"{BASE_URL}/embeddings", json={})
    with pytest.raises(RecordingNotSaved, match="ask/case_one was not saved"):
        recorder.finish(completed=False)

    assert path.read_text(UTF8) == "committed"
    assert inner.closed


class _BrokenStream(httpx.SyncByteStream):
    """A reply that drops after its first chunk and remembers being closed or read again."""

    def __init__(self) -> None:
        """Start unread and open."""
        self.reads = 0
        self.closed = False

    def __iter__(self) -> Iterator[bytes]:
        """Yield one chunk, then fail like a dropped connection."""
        self.reads += 1
        yield b'{"type": "started"}\n'
        raise httpx.RemoteProtocolError("dropped")

    def close(self) -> None:
        """Remember the close."""
        self.closed = True


def test_broken_stream_is_closed_not_drained_and_not_saved(tmp_path: Path) -> None:
    """A reply that drops mid-stream closes its connection and leaves no recording behind."""
    stream = _BrokenStream()
    inner = httpx.MockTransport(lambda _: httpx.Response(200, stream=stream))
    recorder = RecordingTransport(KEY, "m", tmp_path, inner)

    with (
        httpx.Client(transport=recorder) as client,
        pytest.raises(httpx.RemoteProtocolError),
        client.stream("POST", f"{BASE_URL}/answer/lecture", json={}) as response,
    ):
        response.read()
    with pytest.raises(RecordingNotSaved):
        recorder.finish(completed=True)

    assert stream.closed and stream.reads == 1
    assert not KEY.path(tmp_path).exists()


def _echo_lengths(request: httpx.Request) -> httpx.Response:
    """A fake embeddings service whose vector is the length of the one text it gets."""
    texts = json.loads(request.content)["texts"]
    return httpx.Response(200, json={"enabled": True, "model": "m", "vectors": [[len(texts[0])]]})


def test_replay_matches_out_of_order_calls_by_request_body(tmp_path: Path) -> None:
    """Calls the pipeline sends at once may arrive in any order; each gets its own reply."""
    recorder = RecordingTransport(KEY, "m", tmp_path, httpx.MockTransport(_echo_lengths))
    live = AIClient(base_url=BASE_URL, transport=recorder)
    live.embed_texts(["a"])
    live.embed_texts(["abc"])
    recorder.finish(completed=True)

    replay = ReplayTransport.load(KEY, tmp_path)
    client = AIClient(base_url=BASE_URL, transport=replay)

    assert client.embed_texts(["abc"]).vectors == [[3.0]]
    assert client.embed_texts(["a"]).vectors == [[1.0]]
    assert (replay.replayed_calls, replay.drifted_calls) == (2, 0)
    replay.finish(completed=True)


def test_replay_falls_back_to_the_next_call_on_the_same_path(tmp_path: Path) -> None:
    """A changed request body gets the next reply of its own endpoint, and counts as drifted."""
    recorder = RecordingTransport(KEY, "m", tmp_path, httpx.MockTransport(_service))
    live = AIClient(base_url=BASE_URL, transport=recorder)
    live.embed_texts(["a"])
    live.rerank_documents("q", ["d"])
    recorder.finish(completed=True)

    replay = ReplayTransport.load(KEY, tmp_path)
    client = AIClient(base_url=BASE_URL, transport=replay)

    assert client.rerank_documents("other", ["e"]).scores == [0.9]
    assert client.embed_texts(["b"]).vectors == [[0.5, 0.5]]
    assert (replay.replayed_calls, replay.drifted_calls) == (2, 2)
    replay.finish(completed=True)
