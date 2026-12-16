"""HTTP probes with timing, through the standard library only."""

import json
import time
import urllib.error
import urllib.request
from typing import NamedTuple, Protocol

type JsonValue = dict[str, JsonValue] | list[JsonValue] | str | int | float | bool | None

REQUEST_TIMEOUT_SECONDS = 10.0
"""A probe that waits longer than this counts as no answer."""

SSE_ID_PREFIX = b"id:"
JSON_TYPE = "application/json"


class Probe(NamedTuple):
    """One HTTP answer: status (``None`` when nothing answered), time taken, parsed JSON body."""

    status: int | None
    seconds: float
    body: JsonValue


class Http(Protocol):
    """What drills need from HTTP; tests pass a fake."""

    def get(self, url: str) -> Probe:
        """Send a GET."""
        ...

    def post(self, url: str, payload: JsonValue = None) -> Probe:
        """Send a POST with an optional JSON body."""
        ...

    def count_events(self, url: str, seconds: float) -> int:
        """Count server-sent events received from ``url`` within ``seconds``."""
        ...


def _parse(raw: bytes) -> JsonValue:
    """Parse a JSON body, or keep it as text when it is not JSON.

    Args:
        raw: Response bytes.

    Returns:
        The parsed value.
    """
    try:
        return json.loads(raw)
    except ValueError:
        return raw.decode(errors="replace")


class UrllibHttp:
    """Real probes against the drill stack."""

    def _send(self, request: urllib.request.Request) -> Probe:
        """Send one request and time it, turning HTTP errors into their status.

        Args:
            request: The prepared request.

        Returns:
            The probe result.
        """
        started = time.monotonic()
        try:
            with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                return Probe(response.status, time.monotonic() - started, _parse(response.read()))
        except urllib.error.HTTPError as error:
            return Probe(error.code, time.monotonic() - started, _parse(error.read()))
        except OSError:
            return Probe(None, time.monotonic() - started, None)

    def get(self, url: str) -> Probe:
        """Send a GET.

        Args:
            url: Full URL.

        Returns:
            The probe result.
        """
        return self._send(urllib.request.Request(url))

    def post(self, url: str, payload: JsonValue = None) -> Probe:
        """Send a POST with an optional JSON body.

        Args:
            url: Full URL.
            payload: JSON body, or ``None`` for none.

        Returns:
            The probe result.
        """
        data = None if payload is None else json.dumps(payload).encode()
        headers = {} if data is None else {"Content-Type": JSON_TYPE}
        return self._send(urllib.request.Request(url, data=data, headers=headers, method="POST"))

    def count_events(self, url: str, seconds: float) -> int:
        """Read a server-sent event stream for a while and count the events seen.

        Developer note: the stream replays every stored event first, so a later look at the
        same job sees at least as many; a higher count proves the job kept reporting.

        Args:
            url: The event stream URL.
            seconds: How long to read.

        Returns:
            Events seen (each stored event carries one ``id:`` line).
        """
        count = 0
        deadline = time.monotonic() + seconds
        try:
            with urllib.request.urlopen(url, timeout=seconds) as stream:
                while time.monotonic() < deadline:
                    line = stream.readline()
                    if not line:
                        break
                    count += line.startswith(SSE_ID_PREFIX)
        except OSError:
            pass
        return count
