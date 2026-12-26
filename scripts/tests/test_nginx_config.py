"""The frontend's nginx rules that no other test sees, because they only run inside Docker."""

import re
from pathlib import Path

CONFIG = (Path(__file__).resolve().parents[2] / "frontend" / "nginx.conf").read_text()


def _blocks(keyword: str) -> list[str]:
    """Return the body of every block without nested blocks that starts with ``keyword``."""
    return re.findall(rf"^\s*{keyword}[^\n]*\{{([^}}]*)\}}", CONFIG, flags=re.MULTILINE)


def test_a_recreated_backend_is_looked_up_again() -> None:
    """A name resolved only at startup would leave every /api call on the old IP (502)."""
    (upstream,) = _blocks("upstream")
    assert re.search(r"^\s*resolver 127\.0\.0\.11 ", upstream, flags=re.MULTILINE)
    assert re.search(r"^\s*server backend:8000 resolve;", upstream, flags=re.MULTILINE)
    (api,) = _blocks("location /api/")
    assert "proxy_pass http://backend_api/;" in api


def test_the_event_stream_is_never_compressed() -> None:
    """Gzip collects output before sending it, which would hold back live job events."""
    (types,) = re.findall(r"^\s*gzip_types ([^;]+);", CONFIG, flags=re.MULTILINE)
    assert "application/javascript" in types.split()
    assert not {"text/event-stream", "*"} & set(types.split())


def test_no_location_drops_the_security_headers() -> None:
    """One ``add_header`` inside a location removes every inherited header there."""
    locations = _blocks("location")
    assert locations
    assert not [body for body in locations if "add_header" in body]
    assert "Content-Security-Policy" in CONFIG


def test_a_missing_asset_is_not_cached() -> None:
    """``always`` would send the one-year cache header with a 404 too."""
    (value,) = re.findall(r"add_header Cache-Control ([^;]+);", CONFIG)
    assert "always" not in value
