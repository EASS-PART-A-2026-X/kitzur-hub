# YouTube Link Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Paste a YouTube link in "Add lecture" and get a lecture with timestamped segments.

**Architecture:** A new importer module turns a YouTube URL into a `RawTranscript` through an
injectable fetcher (the `youtube-transcript-api` library in production, a fake in tests), then
reuses the shared normalizer and the file import's save path. A new endpoint takes `{url}`; the
Add lecture dialog gets a link field that reuses the upload result rows.

**Tech Stack:** FastAPI, SQLModel, `youtube-transcript-api` 1.2.6, httpx (oEmbed title), React 19,
Mantine, TanStack Query, i18next, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-youtube-link-import-design.md`

## Global Constraints
- Dependency: `youtube-transcript-api>=1.2.6` in `backend/pyproject.toml` (owner approved, 2026-12-17).
- Tests never touch the network: the fetcher and the oEmbed title call are dependencies, overridden in tests.
- No magic strings or numbers: reasons are a `StrEnum`, the 30 s join window and the timeouts are named constants with a why.
- Error texts live in `backend/app/messages.py`; Hebrew labels in `frontend/src/i18n/locales/he.ts`.
- After any API change: `uv run python -m scripts.export_openapi` (backend), then `npm run gen:api` (frontend).
- The shared `merge()` is not changed (existing lecture hashes must stay stable).
- Do not commit; the owner commits.

## Review Focus
- A link with extra params (`&t=120s`, `&list=...`, `?si=...`) must still resolve to the video id.
- A link to a playlist, channel, or non-YouTube site must give `invalid_link`, not a crash or a fetch.
- Whitespace around the pasted link must be ignored.
- Captions with empty or `[Music]`-only pieces must not create empty segments (normalizer drops empty text; covered by the join test).
- Pasting the same video twice must give the 409 with the existing lecture link.

---

### Task 1: YouTube importer (link parsing, caption joining, error mapping)

**Files:**
- Create: `backend/app/importers/youtube.py`
- Modify: `backend/app/importers/common.py` (new `LinkImportReason`, `LinkImportError`), `backend/app/messages.py`, `backend/app/models/lecture.py` (`SourceFormat.YOUTUBE = "youtube"`), `backend/pyproject.toml`, `backend/uv.lock`
- Test: `backend/tests/test_youtube_importer.py`

**Interfaces:**
- Produces:
  - `class LinkImportReason(StrEnum)`: `INVALID_LINK`, `VIDEO_UNAVAILABLE`, `NO_CAPTIONS`, `BLOCKED`, `FETCH_FAILED`.
  - `class LinkImportError(TranscriptError)` with `.reason: LinkImportReason`.
  - `video_id(url: str) -> str` raising `LinkImportError(INVALID_LINK)`.
  - `@dataclass Caption(start_sec: float, duration_sec: float, text: str)`.
  - `CaptionFetcher = Callable[[str], list[Caption]]`, `TitleFetcher = Callable[[str], str | None]`.
  - `fetch_captions(video_id: str) -> list[Caption]` (real library; Hebrew `he`/`iw`, then `en`, then the first available track; maps library exceptions via `reason_for(exc)`).
  - `reason_for(exc: Exception) -> LinkImportReason`: `RequestBlocked`/`IpBlocked` -> BLOCKED; `TranscriptsDisabled`/`NoTranscriptFound` -> NO_CAPTIONS; `VideoUnavailable`/`VideoUnplayable`/`AgeRestricted`/`InvalidVideoId` -> VIDEO_UNAVAILABLE; anything else -> FETCH_FAILED.
  - `fetch_title(video_id: str) -> str | None` (oEmbed via httpx, any failure -> None).
  - `join_captions(captions: list[Caption]) -> list[RawSegment]`: consecutive pieces joined while the block spans at most `JOIN_WINDOW_SEC = 30` and stays within `MERGE_MAX_CHARS`; `name=None`.
  - `import_youtube(url: str, fetch: CaptionFetcher, title: TitleFetcher) -> NormalizedTranscript` (title fallback `YouTube <id>`).

- [ ] **Step 1: Write failing tests**
  - `test_video_id_accepts_known_forms`: parametrize `https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=120s`, `https://youtu.be/dQw4w9WgXcQ?si=x`, `https://m.youtube.com/watch?v=dQw4w9WgXcQ`, `https://www.youtube.com/shorts/dQw4w9WgXcQ`, `https://www.youtube.com/embed/dQw4w9WgXcQ`, `https://www.youtube.com/live/dQw4w9WgXcQ`, `"  youtube.com/watch?v=dQw4w9WgXcQ  "` -> `"dQw4w9WgXcQ"`.
  - `test_video_id_rejects_other_links`: `https://vimeo.com/123`, `https://www.youtube.com/playlist?list=PL1`, `https://www.youtube.com/@channel`, `not a url`, `https://youtu.be/short` -> `LinkImportError` with `reason == INVALID_LINK`.
  - `test_join_captions_groups_into_30_second_blocks`: pieces at 0, 4, 8, ..., 64 s (4 s each) -> blocks start at 0, 32, 64; texts joined with spaces.
  - `test_reason_for_maps_library_errors`: one case per mapping row above, built from the library's exception classes.
  - `test_import_youtube_uses_title_and_fallback`: fake fetchers; title `"שיעור 3"` is used; `None` gives `"YouTube dQw4w9WgXcQ"`; segments have `SpeakerRole.UNKNOWN`.
  - `test_import_youtube_empty_captions_is_no_captions`: fetch returns `[]` -> `LinkImportError(NO_CAPTIONS)`.
- [ ] **Step 2:** `cd backend && uv run pytest tests/test_youtube_importer.py` -> FAIL (module missing).
- [ ] **Step 3:** `uv add "youtube-transcript-api>=1.2.6"`, implement the interfaces above.
- [ ] **Step 4:** same command -> PASS; `uv run pytest tests/test_migrations.py` -> PASS (if `test_models_match_migrations` flags the enum, add migration `0009_youtube_source.py` widening the column with `batch_alter_table`).

### Task 2: Import-link endpoint

**Files:**
- Modify: `backend/app/routers/lectures.py`, `backend/app/errors.py` (`LinkImportFailure(BaseModel): message: str; reason: LinkImportReason`), `backend/app/importers/__init__.py` (`build_link_lecture(course_id, url, fetch, title) -> Lecture`)
- Test: `backend/tests/test_import_link_endpoint.py`

**Interfaces:**
- Consumes: Task 1.
- Produces: `POST /courses/{course_id}/lectures/import-link`, body `LinkImport(url: str, max 2048, extra="forbid")`, 201 `LecturePublic`, 409 `DuplicateLecture`, 422/502/503 `LinkImportFailure`. Dependencies `get_caption_fetcher() -> CaptionFetcher`, `get_title_fetcher() -> TitleFetcher` (overridable). Shared save path `save_imported(session, background, engine, make_ai, lecture) -> LecturePublic` used by both import endpoints (duplicate check, add, index, commit, embed).

- [ ] **Step 1: Write failing tests** (fakes via `app.dependency_overrides`):
  - `test_link_import_creates_youtube_lecture`: 201, `source_format == "youtube"`, `segment_count > 0`, title from fake.
  - `test_link_import_twice_is_409_with_lecture_id`.
  - `test_link_import_invalid_link_is_422_with_reason`: `detail.reason == "invalid_link"`, fetcher never called.
  - `test_link_import_maps_reasons_to_status`: fake raising `LinkImportError(BLOCKED)` -> 503, `FETCH_FAILED` -> 502, `NO_CAPTIONS` -> 422.
  - `test_link_import_unknown_course_is_404`.
- [ ] **Step 2:** `uv run pytest tests/test_import_link_endpoint.py` -> FAIL.
- [ ] **Step 3:** Implement as a sync `def` endpoint (FastAPI runs it in the thread pool); fetch before any write. Status by reason from one mapping constant.
- [ ] **Step 4:** `uv run pytest tests/test_import_link_endpoint.py tests/test_import_endpoint.py` -> PASS; `uv run python -m scripts.export_openapi`.

### Task 3: Add lecture dialog link field

**Files:**
- Create: `frontend/src/components/LectureLinkForm.tsx`
- Modify: `frontend/src/components/AddLectureModal.tsx`, `frontend/src/hooks/useLectures.ts` (`useImportLectureLink(courseId)`), `frontend/src/i18n/locales/he.ts` (`lectures.link.*` label, placeholder, submit, one message per reason), `frontend/src/api/*` (regenerated), `frontend/e2e/ui-states.spec.ts`

**Interfaces:**
- Consumes: Task 2 generated types (`LinkImportReason`, `LinkImportFailure`).
- Produces: link rows in the same `UploadResults` list (row name is the link). Error text: when `detail.reason` is a `LinkImportReason`, show `lectures.link.reason.<reason>`; otherwise the generic `errors.<kind>`. Type guard for the detail, no casts.

- [ ] **Step 1:** e2e tests in `ui-states.spec.ts` with a mocked route: pasting a link shows the imported row with a link to the lecture; a 422 `no_captions` shows its Hebrew message.
- [ ] **Step 2:** `scripts/check_all.sh e2e` -> the new tests FAIL.
- [ ] **Step 3:** `npm run gen:api`, implement the form (Mantine `TextInput` + `Button`, disabled while empty or pending) and the reason message.
- [ ] **Step 4:** `scripts/check_all.sh e2e` -> PASS; look at the dialog in a browser at desktop and phone width.

### Task 4: Real fetch, docs, full checks
- [ ] One real import by hand against local backend with a captioned Hebrew lecture video; record the result (or why it failed, for example an IP block).
- [ ] Append the decision to `docs/decisions.md`; README: the link import, its limits (captions only, no speakers, cloud IPs blocked, unofficial library).
- [ ] `scripts/check_all.sh` and `scripts/check_all.sh e2e` pass; quote last lines.
