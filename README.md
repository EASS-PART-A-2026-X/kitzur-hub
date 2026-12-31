<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/kitzurhub-banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/kitzurhub-banner.svg">
    <img src="docs/media/kitzurhub-banner.svg" alt="KitzurHub: Your lecturer, searchable." width="800">
  </picture>
</h1>

**A Hebrew study hub for all your university courses.**

Import lecture transcripts, a syllabus and past exams. Get structured summaries, answers in the
lecturer's own words (each one a link to the right moment in the lecture), and mock exams written in
the lecturer's style.

[![CI](https://github.com/EASS-PART-A-2026-X/kitzur-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/EASS-PART-A-2026-X/kitzur-hub/actions/workflows/ci.yml)
![Python 3.14](https://img.shields.io/badge/python-3.14-3776ab)
![FastAPI](https://img.shields.io/badge/FastAPI-009688)
![Pydantic AI](https://img.shields.io/badge/Pydantic%20AI-e92063)
![React 19](https://img.shields.io/badge/React%2019-149eca)
![Docker Compose](https://img.shields.io/badge/Docker%20Compose-2496ed)

[Features](#features) · [Quick start](#quick-start) · [Architecture](#architecture) · [Quality](#quality) · [Documentation](#documentation) · [Course requirements](#course-requirements)

<img src="docs/media/tour.gif" alt="A tour of KitzurHub: the home dashboard, the exam on the calendar, a course's lectures and a lecture summary with its topic map" width="860">

</div>

> EASS course project (HIT, semester A 2026-27). Graders: every EX3 requirement is mapped to
> its evidence in [Course requirements](#course-requirements).

## Why

A student's course knowledge is spread across hours of Zoom recordings, a syllabus PDF and old
exams. It is hard to know what was actually said, what is left to do, and what the exam really
tests. KitzurHub turns that material into one place you can search, practise and plan from.

## Features

Every screen works in a light and a dark theme, and the screenshots below follow your GitHub theme.
The GIFs are recordings of the running app with the waiting time sped up: the answer in "Ask the
lecture" comes from a live model, and the lecture analysis replays a prepared result offline (see
[Quick start](#quick-start)).

### Know what to do next

The home page puts all your courses in one place: the next thing to do, this week's tasks, and a
calendar of deadlines and exams. Each course opens on its own desk, with an exam countdown, a
suggested next step, six tools, the upcoming dates and the syllabus one click away.

<table>
<tr>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/home-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/home-light.png">
  <img src="docs/media/home-light.png" alt="Home dashboard: course cards, the next task, the tasks of the week and a calendar" width="100%">
</picture></td>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/desk-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/desk-light.png">
  <img src="docs/media/desk-light.png" alt="Course desk: exam countdown, next step, six tools and upcoming dates" width="100%">
</picture></td>
</tr>
<tr>
<td align="center"><sub><b>Home:</b> all courses, tasks and exams</sub></td>
<td align="center"><sub><b>Course desk:</b> one course at a glance</sub></td>
</tr>
</table>

### Import a lecture from Zoom

Drag one button to the bookmarks bar, once. From then on, a click on it in a Zoom recording that has a
transcript sends that transcript to KitzurHub, with nothing to download. Pick a course, and the lecture
is ready to read, ask about and summarize. The transcript travels inside the browser, using your own
Zoom sign-in.

<p align="center">
<img src="docs/media/zoom-import.gif" alt="Dragging the KitzurHub button to the bookmarks bar, clicking it on a Zoom recording, choosing a course, and opening the imported lecture" width="860">
</p>

### Ask the lecture

Ask in Hebrew and get an answer built only from the transcripts. Every quote is checked against
the stored transcript, and its timestamp opens the lecture at that exact passage. When the lectures do
not cover a question, a short general answer is clearly labelled as such.

<p align="center">
<img src="docs/media/ask.gif" alt="Asking a question in Hebrew, getting an answer with three quotes, and jumping to the quoted passage in the transcript" width="860">
</p>

<details>
<summary>Screenshot: an answer and its sources</summary>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/ask-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/ask-light.png">
  <img src="docs/media/ask-light.png" alt="A Hebrew answer followed by timestamped quotes from the lecture" width="100%">
</picture>

</details>

### Watch a lecture become a summary

One click runs three steps in parallel: exam hints, the summary and the deadlines mentioned in class.
A live loader shows each step as it happens, streamed over Server-Sent Events. The result is a summary
by topic (what, why, how, a worked example and a glossary) with a topic map that stays in view while
you read.

<p align="center">
<img src="docs/media/lecture-analysis.gif" alt="Starting a lecture analysis, following its live progress, and reading the finished summary" width="860">
</p>

<details>
<summary>Screenshot: a finished summary</summary>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/lecture-summary-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/lecture-summary-light.png">
  <img src="docs/media/lecture-summary-light.png" alt="A lecture summary with an exam hint, a short overview, a worked example and a topic map" width="100%">
</picture>

</details>

### Exam radar

The radar collects every "this will be on the exam" moment from all the lectures: what the lecturer
announced, questions raised in class and common mistakes. Filter by topic or by
kind of hint, read the original quote, and jump to its timestamp. These topics also get more weight in
mock exams.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/radar-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/radar-light.png">
  <img src="docs/media/radar-light.png" alt="Exam radar: topic filters above exam hints, each with a quote and a timestamp" width="100%">
</picture>

### Mock exams and practice

Past exams become an exam template (structure, points, "choose 2 of 3"). New questions follow it,
grounded in the lectures. Keys are checked by deterministic solvers and an independent second solve,
and grading is done by the server, never by AI. Between exams, practise with flashcards and questions
that include formulas, tables and graphs. Practice cards are written when you ask for them.

<table>
<tr>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/mock-exam-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/mock-exam-light.png">
  <img src="docs/media/mock-exam-light.png" alt="A generated mock exam" width="100%">
</picture></td>
<td width="50%"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/practice-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/practice-light.png">
  <img src="docs/media/practice-light.png" alt="A practice question about a minimum spanning tree, with a weighted graph" width="100%">
</picture></td>
</tr>
<tr>
<td align="center"><sub><b>Mock exam:</b> in the lecturer's style</sub></td>
<td align="center"><sub><b>Practice:</b> a question with a graph</sub></td>
</tr>
</table>

**Also included:** a lecture added from a YouTube link (its captions become the transcript), and a
live `/status` page.

## Quick start

Requires Docker Desktop.

```bash
git clone https://github.com/EASS-PART-A-2026-X/kitzur-hub.git && cd kitzur-hub
docker compose up --build --wait
open http://localhost:8501
```

Port 8000 or 8501 already taken? Pick others:
`BACKEND_PORT=18000 FRONTEND_PORT=18501 docker compose up --build --wait`, then open that frontend port.

It runs offline by default (`AI_MODEL=test`, no key needed). The first start seeds two courses, the
same on every machine: the EASS course itself (two lectures, practice questions, deadlines) and a
full Algorithms 1 semester (12 lectures, a synthetic past exam with its template, and one finished
mock exam). All transcripts are real lectures, anonymized; the Algorithms 1 ones are also edited, and
their dates are demo values.

**Try it:** open a lecture and click "סכמו את ההרצאה". The summary, exam hints, tasks and practice
cards of the seeded lectures were prepared in advance: Claude wrote them through this app's own
pipeline, prompts and checks, and a second pass checked them against the transcripts. Offline, the
same jobs replay them at a live pace, about 12 seconds per lecture. A lecture you upload yourself
gets a clearly marked demo result instead. For real AI answers, copy `.env.example` to `.env` and
set:

```bash
AI_MODEL=openrouter:meta/muse-ember-1.1
OPENROUTER_API_KEY=sk-or-...
```

Running without Docker, configuration and tests: [docs/development.md](docs/development.md).

## Architecture

```mermaid
flowchart LR
    B([Browser]) --> F["frontend<br/>React + nginx<br/>:8501"]
    F -- "/api" --> BE["backend<br/>FastAPI + job queue<br/>:8000"]
    BE --> DB[("SQLite<br/>volume")]
    BE -- "NDJSON stream" --> AI["ai-service<br/>Pydantic AI<br/>internal only"]
    AI --> OR{{OpenRouter}}
```

| Service | Stack | Role |
| --- | --- | --- |
| [`frontend/`](frontend/README.md) | React 19, TypeScript, Mantine (RTL), TanStack Query, i18next | The app; nginx serves it and proxies `/api` |
| [`backend/`](backend/README.md) | FastAPI, SQLModel, SQLite, Alembic | API, transcript import, search, durable job queue, solvers, grading |
| [`ai-service/`](ai-service/README.md) | Pydantic AI on OpenRouter | Agents behind a streaming contract; reachable only by the backend |
| [`contracts/`](contracts/README.md) | Pydantic | Models and enums shared by backend and AI service, defined once |

Slow AI work runs as jobs on a durable SQLite queue with leases, retries and crash recovery. The
browser follows each job live over Server-Sent Events, and every progress event comes from
something that actually happened in the pipeline, never from a timer.

## Quality

| | |
| --- | --- |
| **Tests** | About 2,900 automated tests: pytest (backend, AI service, contracts, evals, repo scripts), Vitest with Testing Library, and Playwright end to end. None calls a paid API. |
| **CI** | [GitHub Actions](.github/workflows/ci.yml) runs [`scripts/check_all.sh`](scripts/check_all.sh) on every PR: tests, Ruff, Biome, typecheck, OpenAPI drift, offline evals, e2e, Docker image builds. |
| **AI evals** | 29 cases over 4 suites on `meta/muse-ember-1.1` (effort `low`), 2026-12-29. The questions suite passed 20 to 22 of 22 cases in five live attempts, against 15 of 22 for a baseline without AI; one attempt missed a threshold after provider errors. Mock exams passed 3 of 3. Known limitation: the evals check that answers cite real quotes, not that every answer is right. CI replays a passing recording offline. [Every attempt](evals/README.md#recorded-results-2026-12-29), [model benchmark](docs/benchmarks/2026-12-16-openrouter-model-eval.md). |
| **Failure drills** | 6 of 6 pass: AI down, backend down, backend crash with job recovery, queue full, slow AI, backup and restore. [Runbook](docs/runbook.md). |
| **Guards** | Each guard was removed once to prove that a test fails without it. [Guard list](docs/guards.md). |

## Documentation

| Document | Contents |
| --- | --- |
| [docs/development.md](docs/development.md) | Local run, configuration, tests, manual checks, repository layout |
| [docs/api.md](docs/api.md) | Endpoints, data model, job queue, AI service contract, import and grading rules |
| [docs/runbook.md](docs/runbook.md) | Failure drills and their last run, status page, backup and restore, troubleshooting |
| [deploy/azure/README.md](deploy/azure/README.md) | Hosting for the class: frontend on Cloudflare Pages, backend and AI service on one Azure for Students VM |
| [docs/guards.md](docs/guards.md) | Every guard and the test that fails without it |
| [evals/README.md](evals/README.md) | AI evaluation suites, how to run and record them, results |
| [docs/decisions.md](docs/decisions.md) | Decision log |
| [AGENTS.md](AGENTS.md) | Rules and code standards for AI coding agents in this repo |

## Course requirements

| EX3 requirement | Where |
| --- | --- |
| Three application services | `frontend`, `backend`, `ai-service` in [`compose.yaml`](compose.yaml) |
| Pydantic AI | [`ai-service/`](ai-service/README.md) |
| Docker Compose with health checks | [`compose.yaml`](compose.yaml), [Quick start](#quick-start) |
| Persistent data and initialization | `backend-data` volume; seed on first start ([development.md](docs/development.md#run-locally-three-terminals)) |
| Automated and failure tests | [Quality](#quality), [runbook.md](docs/runbook.md) |
| Basic CI | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |
| AI evaluation dataset with results | [`evals/`](evals/README.md) |
| Runbook | [docs/runbook.md](docs/runbook.md) |
| Demo video (English) | Linked here at release (`v1.0.0`) |
| AI-use note | [AI use](#ai-use) |
| Open-source contributions | [Open-source contributions](#open-source-contributions) |

## AI use

- **Tools:** Claude Code (Anthropic) as a pair programmer, and Cursor as an IDE with several models.
- **What they did:** helped plan each stage and drafted its code and tests.
- **What I did:** reviewed every stage's code and design decisions. A stage was marked done only
  after `scripts/check_all.sh` passed. I ran the Docker and browser checks on my own machine,
  including screenshots of each screen and deliberate "break it" runs to confirm that the tests
  catch real bugs.
- **Upstream work:** I wrote all maintainer-facing text in my open-source PRs myself.

## Open-source contributions

Three merged upstream pull requests by Gitam Shimoni ([@GitamShimoni](https://github.com/GitamShimoni)):

| Repository | License | Stars (checked) | PR | Contribution | Merged |
| --- | --- | --- | --- | --- | --- |
| [Kludex/starlette](https://github.com/Kludex/starlette) | BSD-3-Clause | 12.7k (2026-10-26) | [#3713](https://github.com/Kludex/starlette/pull/3713) | Docs: replaced the removed `route()` decorator hint in the host routing example with `Router(routes=[...])` | 2026-10-23, commit `fe000fb` |
| [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) | MIT | 19.6k (2026-10-26) | [#11149](https://github.com/pydantic/pydantic-ai/pull/11149) | Docs: replaced the deprecated Cerebras model `llama-3.3-70b` with `gpt-oss-120b` | 2026-10-25 via merge queue, commit `ead5e54` |
| [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) | MIT | 19.6k (2026-10-26) | [#10625](https://github.com/pydantic/pydantic-ai/pull/10625) | Docs: Heroku examples use Heroku's model ID `claude-4-5-sonnet` | 2026-10-22 via merge queue, commit `04942a9` |

`Kludex/starlette` is the official upstream of Starlette (project site starlette.dev).
