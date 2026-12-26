"""POST /embeddings and /rerank: offline answers and OpenRouter parsing, all without network."""

import json
from collections.abc import Callable, Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.retrieval import get_transport
from app.settings import Settings, get_settings

LIVE_MODEL = "z-ai/glm-5.3-flash"
Handler = Callable[[httpx.Request], httpx.Response]


class OpenRouter:
    """Fake OpenRouter: answers with a canned reply and records every request."""

    def __init__(self, reply: httpx.Response | Exception) -> None:
        """Set the reply, or an exception the transport raises instead."""
        self.reply = reply
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        """Record the request and answer it."""
        self.requests.append(request)
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply

    def body(self) -> dict:
        """Return the JSON body of the only request."""
        assert len(self.requests) == 1
        return json.loads(self.requests[0].content)


@pytest.fixture
def use() -> Iterator[Callable[..., None]]:
    """Yield a setter for the settings and fake OpenRouter the app uses; reset afterwards."""

    def setter(handler: Handler, **settings: object) -> None:
        """Make the app use these settings, a fake key and this fake OpenRouter."""
        app.dependency_overrides[get_settings] = lambda: Settings.model_validate(
            {"openrouter_api_key": "k", **settings}
        )
        app.dependency_overrides[get_transport] = lambda: httpx.MockTransport(handler)

    yield setter
    app.dependency_overrides.clear()


def embedding(index: int, value: float) -> dict:
    """Return one OpenRouter embedding item."""
    return {"index": index, "embedding": [value, value + 1]}


def test_offline_embeddings_and_rerank_make_no_calls(
    client: TestClient, use: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """With AI_MODEL=test both endpoints answer enabled=False and never build an HTTP client."""
    router = OpenRouter(httpx.Response(200))
    use(router, ai_model="test")

    def fail_client(*_args: object, **_kwargs: object) -> object:
        raise AssertionError("httpx.AsyncClient should not be constructed offline")

    monkeypatch.setattr(httpx, "AsyncClient", fail_client)
    embed = client.post("/embeddings", json={"texts": ["גרף"]}).json()
    scores = client.post("/rerank", json={"query": "q", "documents": ["a"]}).json()
    assert embed == {"enabled": False, "model": "test", "vectors": []}
    assert scores == {"enabled": False, "model": "test", "scores": []}
    assert router.requests == []


def test_rerank_switched_off_makes_no_call(
    client: TestClient, use: Callable[..., None], monkeypatch: pytest.MonkeyPatch
) -> None:
    """RERANK_ENABLED=false disables the reranker without opening an HTTP client."""
    router = OpenRouter(httpx.Response(200))
    use(router, ai_model=LIVE_MODEL, rerank_enabled=False)

    def fail_client(*_args: object, **_kwargs: object) -> object:
        raise AssertionError("httpx.AsyncClient should not be constructed when rerank is off")

    monkeypatch.setattr(httpx, "AsyncClient", fail_client)
    scores = client.post("/rerank", json={"query": "q", "documents": ["a"]}).json()
    assert scores == {"enabled": False, "model": "typesafe/jev-1.14", "scores": []}
    assert router.requests == []


def test_embeddings_sorted_by_index(client: TestClient, use: Callable[..., None]) -> None:
    """Vectors come back in request order even when OpenRouter lists them out of order."""
    reply = {"model": "BAAI/bge-m3", "data": [embedding(1, 0.5), embedding(0, 0.1)]}
    router = OpenRouter(httpx.Response(200, json=reply))
    use(router, ai_model=LIVE_MODEL)
    body = client.post("/embeddings", json={"texts": ["a", "b"]}).json()
    assert body == {"enabled": True, "model": "baai/bge-m3", "vectors": [[0.1, 1.1], [0.5, 1.5]]}
    assert router.body() == {"model": "baai/bge-m3", "input": ["a", "b"]}
    assert router.requests[0].url.path.endswith("/embeddings")
    assert router.requests[0].headers["Authorization"] == "Bearer k"


@pytest.mark.parametrize(
    ("reply", "status"),
    [
        (httpx.Response(200, json={"data": [embedding(0, 0.1)]}), 502),
        (httpx.Response(200, json={"data": [embedding(0, 0.1), embedding(0, 0.2)]}), 502),
        (httpx.Response(200, content=b"not json"), 502),
        (httpx.Response(401), 502),
        (httpx.Response(429), 503),
        (httpx.Response(500), 503),
        (httpx.ConnectTimeout("slow"), 503),
    ],
)
def test_embeddings_errors(
    client: TestClient, use: Callable[..., None], reply: httpx.Response | Exception, status: int
) -> None:
    """A short, duplicated or broken reply is a 502; an outage or rate limit is a 503."""
    use(OpenRouter(reply), ai_model=LIVE_MODEL)
    assert client.post("/embeddings", json={"texts": ["a", "b"]}).status_code == status


def test_rerank_batches_one_decisions_call(client: TestClient, use: Callable[..., None]) -> None:
    """All excerpts go in one decisions call, and each noul probability becomes a score."""
    answers = {"d0": {"type": "noul", "noul": 0.97}, "d1": {"type": "noul", "noul": 0.02}}
    router = OpenRouter(httpx.Response(200, json={"model": "jev", "answers": answers}))
    use(router, ai_model=LIVE_MODEL)
    body = client.post(
        "/rerank", json={"query": "מה זה קרוסקל?", "documents": ["קרוסקל", "שעות קבלה"]}
    ).json()
    assert body == {"enabled": True, "model": "typesafe/jev-1.14", "scores": [0.97, 0.02]}
    sent = router.body()
    assert router.requests[0].url.path.endswith("/decisions")
    assert sent["model"] == "typesafe/jev-1.14"
    assert sent["state"].startswith("Student question: מה זה קרוסקל?")
    assert "[0] קרוסקל\n\n[1] שעות קבלה" in sent["state"]
    assert set(sent["questions"]) == {"d0", "d1"}
    assert sent["questions"]["d1"] == {
        "type": "noul",
        "instructions": "Does excerpt [1] directly help answer the student question?",
    }


def test_rerank_clamps_scores(client: TestClient, use: Callable[..., None]) -> None:
    """A probability a hair outside [0, 1] is clamped into it."""
    answers = {"d0": {"noul": 1.0000001}, "d1": {"noul": -0.0001}}
    use(OpenRouter(httpx.Response(200, json={"answers": answers})), ai_model=LIVE_MODEL)
    body = client.post("/rerank", json={"query": "q", "documents": ["a", "b"]}).json()
    assert body["scores"] == [1.0, 0.0]


@pytest.mark.parametrize(
    ("reply", "status"),
    [
        (httpx.Response(200, json={"answers": {"d0": {"noul": 0.5}}}), 502),
        (httpx.Response(200, json={"answers": {"d0": {}, "d1": {}}}), 502),
        (httpx.Response(503), 503),
        (httpx.ConnectError("refused"), 503),
    ],
)
def test_rerank_errors(
    client: TestClient, use: Callable[..., None], reply: httpx.Response | Exception, status: int
) -> None:
    """A missing answer is a 502; an outage is a 503."""
    use(OpenRouter(reply), ai_model=LIVE_MODEL)
    response = client.post("/rerank", json={"query": "q", "documents": ["a", "b"]})
    assert response.status_code == status


@pytest.mark.parametrize("bad_value", ["NaN", "Infinity", "-Infinity"])
def test_rerank_rejects_non_finite_scores(
    client: TestClient, use: Callable[..., None], bad_value: str
) -> None:
    """Non-finite JSON scores fail with 502 before clamping can mask them."""
    raw = f'{{"answers": {{"d0": {{"noul": {bad_value}}}, "d1": {{"noul": 0.5}}}}}}'.encode()
    use(OpenRouter(httpx.Response(200, content=raw)), ai_model=LIVE_MODEL)
    response = client.post("/rerank", json={"query": "q", "documents": ["a", "b"]})
    assert response.status_code == 502


@pytest.mark.parametrize("bad_value", ["NaN", "Infinity", "-Infinity"])
def test_embeddings_rejects_non_finite_vectors(
    client: TestClient, use: Callable[..., None], bad_value: str
) -> None:
    """Non-finite JSON embedding components fail with 502."""
    raw = f'{{"data": [{{"index": 0, "embedding": [0.1, {bad_value}]}}]}}'.encode()
    use(OpenRouter(httpx.Response(200, content=raw)), ai_model=LIVE_MODEL)
    response = client.post("/embeddings", json={"texts": ["a"]})
    assert response.status_code == 502


def test_requests_are_validated(client: TestClient) -> None:
    """Empty batches and unknown fields are rejected before any model work."""
    assert client.post("/embeddings", json={"texts": []}).status_code == 422
    extra = {"query": "q", "documents": ["a"], "x": 1}
    assert client.post("/rerank", json=extra).status_code == 422
