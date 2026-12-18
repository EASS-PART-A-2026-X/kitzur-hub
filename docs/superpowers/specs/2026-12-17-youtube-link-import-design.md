# Add a lecture from a YouTube link: design

Approved by the owner on 2026-12-17 ("YouTube now, we'll add Zoom using the bookmark link").

## Intent
Many course lectures are on YouTube. Pasting the video link in "Add lecture" should create a
lecture with timestamped segments, the same as importing a transcript file, without downloading
captions by hand.

## Goals, non-goals
- Goal: paste a YouTube link, get a lecture (segments, duration, title) in one step.
- Goal: every failure (bad link, video not found or private, no captions, YouTube blocked the
  request) shows its own Hebrew message.
- Non-goal: other links. Zoom recordings keep the existing bookmarklet flow; Drive and others
  have no transcript to fetch.
- Non-goal: speaker names. Captions have none, so every segment is "unknown speaker".
- Anti-goal: tests that touch the network (Hard rule 6).

## Approaches considered
1. **Backend fetch with `youtube-transcript-api` (picked).** No API key, reads manual and
   auto-generated captions, Hebrew included. Unofficial, and YouTube blocks most cloud IPs;
   works from a laptop and local Docker, which is how the app runs.
2. YouTube Data API v3 captions endpoint: needs OAuth and owner rights on the video. Ruled out.
3. Browser bookmarklet on the YouTube page (like the Zoom flow): avoids IP blocks, but adds a
   second manual flow for a case the backend handles in one paste. Kept as a fallback idea.

## Design
- **API:** `POST /courses/{course_id}/lectures/import-link` with `{url}`. Returns the lecture
  (201) like the file import, and the same 409 with `lecture_id` when the transcript is
  already in the course (the existing sha256 check, so re-pasting a video is caught).
- **Link parsing:** accepts `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`, `/live/`
  and `m.`/`music.` hosts. Anything else is a "not a YouTube link" error.
- **Captions:** language order Hebrew (`he`, `iw`), then English, then any available track;
  within a language, manual captions win over auto-generated (the library's own order).
- **Segments:** caption pieces are 2 to 5 seconds long. The YouTube importer joins consecutive
  pieces into blocks of at most 30 seconds and the existing 1500 character limit before the
  shared normalizer. The shared `merge()` stays unchanged so existing lecture hashes do not move.
- **Title:** from YouTube's public oEmbed endpoint; on any failure, `YouTube <video id>`.
- **Source format:** new `SourceFormat.YOUTUBE`.
- **Errors:** a typed detail `{message, reason}` with a `LinkImportReason` enum:
  `invalid_link` (422), `video_unavailable` (422), `no_captions` (422), `blocked` (503),
  `fetch_failed` (502). The frontend maps `reason` to a Hebrew message.
- **Request style:** synchronous; the fetch takes seconds. The endpoint is a plain `def` so
  FastAPI runs the network call in the thread pool.
- **Testing:** the fetcher is a FastAPI dependency; tests override it with a fake. Library
  exceptions are mapped in one function, tested with the library's exception classes.
- **UI:** a link field with an "Add" button above the drop zone in Add lecture; success and
  errors reuse the existing result rows, including the link to an existing lecture on 409.

## Left to the builder
File split, exact Hebrew wording, e2e coverage with a mocked route.
