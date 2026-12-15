"""HTTP transports between the backend's ``AIClient`` and the AI service: replay and record.

Both keep every request they handle in ``sent``, so a scorer can read what the pipeline sent the
model (for example the retrieved excerpts of an ask-the-lecture call).
"""

import hashlib
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import httpx
from app.ai_client import HEALTH_PATH

from evals import messages
from evals.types import RecordedCall, Recording, SuiteName

CONTENT_TYPE = "content-type"
ACCEPT_ENCODING = "accept-encoding"
# Recordings store readable text, so the AI service must not compress its replies.
IDENTITY = "identity"
LINE_BREAK = "\n"
UTF8 = "utf-8"
HEALTHY = {"status": "ok"}


class ReplayError(RuntimeError):
    """A recording is missing or no longer matches what the pipeline sends.

    Developer note: deliberately not an ``httpx.HTTPError``. The backend turns those into
    "AI unavailable", and search treats that as "skip the AI legs", which would hide a stale
    recording behind a quietly worse answer.
    """


@dataclass(frozen=True)
class CaseKey:
    """Which recording a transport replays or writes."""

    suite: SuiteName
    case_id: str

    def path(self, root: Path) -> Path:
        """Return the recording file under ``root``: ``<suite>/<case_id>.json``."""
        return root / self.suite / f"{self.case_id}.json"


class CaseTransport(httpx.BaseTransport):
    """A transport used for one eval case; ``finish`` runs once the case is over."""

    def __init__(self) -> None:
        """Start with no requests seen."""
        self.sent: list[httpx.Request] = []

    def finish(self, *, completed: bool) -> None:
        """Check or save what the case did once it is over; the subclass decides which.

        Args:
            completed: False when the pipeline raised, so there is nothing left to check.
        """


class ReplayTransport(CaseTransport):
    """Answers each AI service call with the next recorded reply, checking method and path."""

    def __init__(self, key: CaseKey, recording: Recording) -> None:
        """Replay ``recording`` for ``key``.

        Args:
            key: The case being replayed, for error messages.
            recording: The recorded calls, in order.
        """
        super().__init__()
        self._key = key
        self._calls = recording.calls
        self._next = 0

    @classmethod
    def load(cls, key: CaseKey, root: Path) -> ReplayTransport:
        """Read a case's recording from ``root``.

        Raises:
            ReplayError: The recording file does not exist.
        """
        path = key.path(root)
        if not path.is_file():
            raise ReplayError(
                messages.RECORDING_MISSING.format(suite=key.suite, case_id=key.case_id, path=path)
            )
        return cls(key, Recording.model_validate_json(path.read_text(encoding=UTF8)))

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        """Return the next recorded reply; health probes always pass and are never recorded.

        Raises:
            ReplayError: The pipeline made more calls than recorded, or a different one.
        """
        if request.url.path == HEALTH_PATH:
            return httpx.Response(httpx.codes.OK, json=HEALTHY)
        request.read()
        self.sent.append(request)
        actual = f"{request.method} {request.url.path}"
        if self._next >= len(self._calls):
            raise ReplayError(
                messages.REPLAY_EXHAUSTED.format(
                    suite=self._key.suite,
                    case_id=self._key.case_id,
                    count=len(self._calls),
                    actual=actual,
                )
            )
        call = self._calls[self._next]
        expected = f"{call.method} {call.path}"
        if expected != actual:
            raise ReplayError(
                messages.REPLAY_MISMATCH.format(
                    suite=self._key.suite,
                    case_id=self._key.case_id,
                    index=self._next + 1,
                    expected=expected,
                    actual=actual,
                )
            )
        self._next += 1
        body = LINE_BREAK.join(call.body_lines).encode(UTF8)
        return httpx.Response(call.status, headers={CONTENT_TYPE: call.content_type}, content=body)

    def finish(self, *, completed: bool) -> None:
        """Fail when a completed pipeline did not use every recorded call.

        Args:
            completed: False when the pipeline raised; its own error is the one to report.

        Raises:
            ReplayError: Some recorded calls were never made.
        """
        unused = len(self._calls) - self._next
        if completed and unused:
            raise ReplayError(
                messages.REPLAY_UNUSED.format(
                    suite=self._key.suite, case_id=self._key.case_id, unused=unused
                )
            )


@dataclass
class _Capture:
    """One forwarded call; its body fills in as the backend reads the reply."""

    method: str
    path: str
    request_sha256: str
    status: int
    content_type: str
    body: bytearray = field(default_factory=bytearray)

    def recorded(self) -> RecordedCall:
        """Freeze the capture into a recording entry."""
        return RecordedCall(
            method=self.method,
            path=self.path,
            request_sha256=self.request_sha256,
            status=self.status,
            content_type=self.content_type,
            body_lines=bytes(self.body).decode(UTF8).split(LINE_BREAK),
        )


class _TeeStream(httpx.SyncByteStream):
    """Passes a reply through chunk by chunk while keeping a copy, so streaming stays live."""

    def __init__(self, inner: httpx.SyncByteStream, capture: _Capture) -> None:
        """Wrap ``inner`` and copy its bytes into ``capture``."""
        self._inner = inner
        self._chunks = iter(inner)
        self._capture = capture

    def __iter__(self) -> Iterator[bytes]:
        """Yield each chunk as it arrives, keeping a copy."""
        for chunk in self._chunks:
            self._capture.body.extend(chunk)
            yield chunk

    def close(self) -> None:
        """Read what the backend left unread (it stops at the result event), then close.

        Developer note: draining keeps the recording a faithful copy of the whole reply, so a
        replay serves exactly what the live service sent.
        """
        for chunk in self._chunks:
            self._capture.body.extend(chunk)
        self._inner.close()


class RecordingTransport(CaseTransport):
    """Forwards every call to the AI service and records the exchange for offline replay."""

    def __init__(
        self,
        key: CaseKey,
        model: str,
        target: Path | None,
        inner: httpx.BaseTransport | None = None,
    ) -> None:
        """Record ``key``'s calls.

        Args:
            key: The case being recorded.
            model: The model label stored with the recording.
            target: Recording root to write ``<suite>/<case_id>.json`` under; None records
                only in memory (a live run without ``--record``).
            inner: The transport that reaches the AI service; a real HTTP transport by default.
        """
        super().__init__()
        self._key = key
        self._model = model
        self._target = target
        self._inner = inner or httpx.HTTPTransport()
        self._captures: list[_Capture] = []

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        """Forward the call, record its request hash, status, content type and body."""
        if request.url.path == HEALTH_PATH:
            return self._inner.handle_request(request)
        request.headers[ACCEPT_ENCODING] = IDENTITY
        content = request.read()
        self.sent.append(request)
        response = self._inner.handle_request(request)
        capture = _Capture(
            method=request.method,
            path=request.url.path,
            request_sha256=hashlib.sha256(content).hexdigest(),
            status=response.status_code,
            content_type=response.headers.get(CONTENT_TYPE, ""),
        )
        self._captures.append(capture)
        stream = response.stream
        if not isinstance(stream, httpx.SyncByteStream):
            stream = httpx.ByteStream(response.read())
        return httpx.Response(
            response.status_code,
            headers=response.headers,
            stream=_TeeStream(stream, capture),
            extensions=response.extensions,
        )

    def recording(self) -> Recording:
        """Return everything recorded so far."""
        return Recording(
            suite=self._key.suite,
            case_id=self._key.case_id,
            model=self._model,
            recorded_at=datetime.now(UTC),
            calls=[capture.recorded() for capture in self._captures],
        )

    def finish(self, *, completed: bool) -> None:
        """Write the recording when a target was given, and close the connection pool.

        Args:
            completed: Ignored: a failed run is recorded too, so offline replays the failure.
        """
        del completed
        if self._target is not None:
            path = self._key.path(self._target)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(self.recording().model_dump_json(indent=2) + LINE_BREAK, encoding=UTF8)
        self._inner.close()
