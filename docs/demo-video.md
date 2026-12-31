# Demo video plan (EX3)

The plan, shot list and English narration for the EX3 recorded demo. Record it after `v1.0.0` is
tagged and CI is green on that commit, because the video has to show both.

## What the course requires

From the EX3 "recorded demo in English" rules in the course notes: one video of 4 to 7 minutes,
in English, in the owner's own voice (no slides-only video, no mockup, no generated voice), showing
the real running app with synthetic data only and no secrets on screen. The link goes in this
README and in the submission, next to `v1.0.0`, and must play while signed out.

| # | Must cover | Scenes |
|---|---|---|
| 1 | Purpose and architecture: frontend, FastAPI backend, separate Pydantic AI service; the backend is the only data owner | 2-3 |
| 2 | A real workflow in the browser, and proof the data is kept by the backend and survives a restart | 4 |
| 3 | An AI request with a validated result, saying whether the model is real or `TestModel` | 5-7 |
| 4 | One deliberate failure, what the user sees, and the recovery | 8 |
| 5 | The release tag or commit, green CI for it, one dated eval result, one known limitation | 9-10 |

## Structure

10 scenes, about 4:55 and about 660 words at a calm 135 words a minute. The times are targets.

| # | Time | Scene | What it shows |
|---|---|---|---|
| 1 | 0:00-0:20 | Hook | A cited answer, then the timestamp jumps to that moment in the transcript |
| 2 | 0:20-0:40 | The problem | Why the product exists, in one breath |
| 3 | 0:40-1:00 | Architecture | Three services and who owns the data |
| 4 | 1:00-1:55 | Import from Zoom and persistence | The import page, the bookmark, the transcript arriving, reload and restart |
| 5 | 1:55-2:35 | Ask the lecture | A question, live progress, an answer with sources |
| 6 | 2:35-2:55 | Not in the lectures | "Not mentioned in the lectures" plus a labelled general answer; real model named |
| 7 | 2:55-3:40 | Mock exam | Confirmed template, new exam, solver keys, results with rewatch links |
| 8 | 3:40-4:05 | Failure and recovery | Stop the AI service, clean message, start it, works |
| 9 | 4:05-4:35 | Verification | `v1.0.0`, green CI on the same commit, dated eval table |
| 10 | 4:35-4:55 | Limitation and close | One known limitation and the closing line |

## Shot list

Record each scene as its own clip, browser on the left and a terminal on the right when needed.
All data comes from the synthetic Algorithms 1 (demo) course.

1. **Hook (0:00).** Ask the lecture with an answer already on screen. Click a timestamp under the
   sources; the transcript scrolls and highlights the passage. The last 10 seconds of the scene 5
   clip work here.
2. **The problem (0:20).** A folder of synthetic files (transcripts, a syllabus, a past exam), then
   the app.
3. **Architecture (0:40).** `docker compose ps` with three healthy services, then 5 seconds of a
   simple diagram (frontend to backend to SQLite, backend to ai-service). A short slide is fine; a
   slides-only video is not.
4. **Import from Zoom and persistence (1:00).** The course desk for a second (countdown, next step).
   Open "ייבוא מ-Zoom" from the course menu (it is also linked from "הוספת הרצאה"). The page shows
   two large numbered cards; hold on them for a second. Card 1: drag the yellow "שליחה ל-KitzurHub"
   button to the bookmarks bar. Card 2: switch to the tab with the synthetic Zoom recording (already
   signed in) and click the bookmark. Back in the Hub, the "התמלול הגיע" card: pick Algorithms 1
   (demo) and press "ייבוא ההרצאה". Cmd+R, the lecture is still there. In the terminal:
   `docker compose down`, then `docker compose up -d --wait` (no `-v`), reload, still there.
5. **Ask the lecture (1:55).** Paste a prepared Hebrew question, for example why greedy fails on
   0/1 knapsack. Show the progress lines (queued, excerpts found, sending to the model, characters
   received), then the answer and its sources.
6. **Not in the lectures (2:35).** A question the course does not cover, for example Docker volumes.
   Show "לא הוזכר בהרצאות" and the label of the general answer. In the terminal:
   `docker compose exec ai-service printenv AI_MODEL`, which prints only the model name. Never
   `env` or `cat .env`.
7. **Mock exam (2:55).** Course materials with the synthetic past exam and its confirmed template
   (show it, do not wait for it). Generate an exam, cut the long wait but keep the progress lines.
   Open it: timer, "choose 2 of 3", a graph question (Prim), type the edge list, get a grade from
   code. On a proof part, open the model solution and mark rubric points. Results by topic, then a
   rewatch link that opens the moment in the lecture. Solve the questions beforehand and plan one
   deliberate mistake so one answer shows red.
8. **Failure and recovery (3:40).** `docker compose stop ai-service`, ask again, see
   "שירות ה-AI לא זמין כרגע. נסו שוב מאוחר יותר.", then `docker compose start ai-service`, ask,
   it works. Optional, if time allows: run the `backend-crash` drill from
   [runbook.md](runbook.md) during a lecture analysis and show the status page recover.
9. **Verification (4:05).** GitHub: the `v1.0.0` tag page, then the green Actions run with the
   same SHA. The dated results table in [evals/README.md](../evals/README.md). Three seconds of
   the guards table.
10. **Limitation and close (4:35).** Back to the course desk or the limitations line in the
    README. Last frame: project name and repo URL.

## Narration script

Short sentences on purpose, so they are easy to say. Every Hebrew label that matters on screen is
translated once in the narration. Values in square brackets come from the repo at tag time.

**1. Hook (0:00-0:20)**

Two weeks before an exam, I don't need another summary. I need to know what my lecturer actually
said. So I ask Kitzur Hub, in Hebrew, and I get an answer quoted from the lecture, with a
timestamp. One click, and I'm at that exact moment in the transcript.

**2. The problem (0:20-0:40)**

A university course lives in hours of Zoom recordings, a syllabus and a few old exams. It's all
there, but you can't search it, and you can't tell what the exam really tests. Kitzur Hub is a
study hub for one course. It turns the lecturer's own words into answers, practice and mock exams.
Everything you'll see today is synthetic demo data.

**3. Architecture (0:40-1:00)**

It runs as three services in Docker Compose. A React frontend behind nginx. A FastAPI backend,
which is the only service that owns the data, in SQLite on a Docker volume. And a separate AI
service, built with Pydantic AI. The AI service has no public port and never touches the database.

**4. Import from Zoom and persistence (1:00-1:55)**

This is the course desk: days until the exam, my next step, and my deadlines. Now I need a lecture
in it. Most students won't install an extension, so the course menu has an import page. Two
numbered steps, in Hebrew. One: drag this yellow button to the bookmarks bar. I only do that once.
Two: open the recording in Zoom and click the bookmark. Back in Kitzur Hub, it says the transcript
arrived. The transcript rides in the link itself, after the hash sign, so it goes straight from
Zoom to my Hub. I pick the course and import. I reload, and the lecture is still here. I'll even
take the whole stack down and bring it back up. Still here. That's the backend and its volume, not
the browser.

**5. Ask the lecture (1:55-2:35)**

Now the main feature. I ask: why does a greedy algorithm fail on 0/1 knapsack? The backend searches
every transcript with SQLite full-text search and embeddings. The question runs as a background
job, and this is real progress, not a fake bar. Every line is an event saved in the database and
streamed live. Here's the answer, with sources. Every quote must exist in the excerpts the backend
found. The backend checks that, and drops anything the model made up.

**6. Not in the lectures (2:35-2:55)**

And if the lecturer never said it? I ask about Docker volumes. It says, in Hebrew, "not mentioned
in the lectures", and adds a short general answer, clearly labelled, with no sources. This
recording uses a real model, [MODEL] through OpenRouter. The tests and CI use Pydantic AI's test
model, with no key and no network.

**7. The mock exam (2:55-3:40)**

The centerpiece is the mock exam. I uploaded a past exam, and the AI proposed its template. I
checked it and confirmed it. Now I generate a new exam in the same style. For the computing parts,
the answer key is not the model's guess. The backend computes it with its own solvers, like
knapsack, Prim and Huffman. I take the exam with a timer. My final answer is checked by code, and
for a proof, I mark the rubric points I reached. The results show my score per topic, and a rewatch
link takes me back to the lecture.

**8. Failure and recovery (3:40-4:05)**

Now let's break it. I stop the AI service and ask again. The backend answers 503 right away, and I
get a clear message: the AI service is not available right now. No stack trace, and nothing stuck.
I start it again, ask again, and it works.

*Optional:* One more. I crash the backend in the middle of a lecture analysis. Docker restarts it,
the job queue recovers the running job, and the status page shows it finish.

**9. Verification (4:05-4:35)**

This is the release, tag v1.0.0. CI is green on this exact commit: tests, lint, type checks,
offline evals and end-to-end tests. These are my evaluation results from [EVAL DATE]: [CASES]
cases over four suites, recorded live and replayed offline in CI. The table lists every live
attempt, also the one that missed a threshold when the provider failed. And this table lists every guard I broke on purpose, to prove that a test catches it.

**10. Limitation and close (4:35-4:55)**

One known limitation: a timestamp opens the transcript, not the Zoom video, because the
university's video player can't open at a given time. Kitzur Hub: your lecturer, searchable.
Thanks for watching.

## Before recording

- [ ] Run from a clean clone of the tag with its own `COMPOSE_PROJECT_NAME`, and a `.env` with the
      real key. Never open `.env` on screen.
- [ ] Fill [MODEL], [EVAL DATE] and [CASES] from `.env` and [evals/README.md](../evals/README.md)
      at tag time (on 2026-12-29 they were `meta/muse-ember-1.1`, 2026-12-29 and 29).
- [ ] Demo course ready: exam date set, 3-4 tasks with due dates, every lecture imported except the
      one scene 4 imports.
- [ ] A synthetic Zoom recording of your own: a short cloud recording where you read part of an
      Algorithms 1 lecture, with automatic transcription. Not a real HIT recording, which shows a
      real lecturer and real content. Check the bookmark works on it first.
- [ ] Run the scene 5 and 6 questions a few times on the real model and check the answers are
      stable.
- [ ] Clean Chrome guest profile: bookmarks bar shown and empty (Cmd+Shift+B) so the drag is
      visible, no extensions, browser zoom 125%.
- [ ] Mac: Do Not Disturb, Dock hidden, terminal font 18 or more, commands ready in history.
- [ ] One timed read-through of the script; mark where it runs long.

## Recording

- **Screen:** QuickTime (Cmd+Shift+5) or OBS, 1920x1080, 30 fps, one clip per scene.
- **Voice:** record the narration over the clips afterwards, with a wired headset or USB mic, in a
  quiet room. Re-record a sentence, not a whole scene.
- **Editing:** iMovie or DaVinci Resolve. Cut long model waits but keep the progress lines, and
  never cut mid-step so the app looks faster than it is.
- **Hebrew UI:** the narration translates every key label once; small English captions at key
  moments are a bonus.
- **Pace:** about 135 words a minute. If the read-through runs past 5:30, shorten scene 7 first.

## After recording

- [ ] Watch the whole video and check no key, email or real person's name is on screen.
- [ ] Export MP4 at 1080p, upload to YouTube as unlisted, open the link in a private window.
- [ ] Add the link to the README and the submission. Never commit the video file.
