<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/kitzurhub-banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/media/kitzurhub-banner.svg">
    <img src="docs/media/kitzurhub-banner.svg" alt="KitzurHub: Your lecturer, searchable." width="800">
  </picture>
</h1>

A Hebrew study hub for one university course. Import lecture transcripts and past exams, ask
questions answered in the lecturer's own words (each one a link to the right moment in the
lecture), and practise on mock exams written in the lecturer's style.

[![CI](https://github.com/EASS-PART-A-2026-X/kitzur-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/EASS-PART-A-2026-X/kitzur-hub/actions/workflows/ci.yml)
![Python 3.14](https://img.shields.io/badge/python-3.14-3776ab)
![FastAPI](https://img.shields.io/badge/FastAPI-009688)
![Pydantic AI](https://img.shields.io/badge/Pydantic%20AI-e92063)
![React 19](https://img.shields.io/badge/React%2019-149eca)
![Docker Compose](https://img.shields.io/badge/Docker%20Compose-2496ed)

<img src="docs/media/ask.gif" alt="Asking a question in Hebrew and getting an answer with timestamped citations from the lecture" width="860">

</div>

> EASS course project (HIT, semester A 2026-27). Graders: every EX3 requirement is mapped to
> its evidence in [Course requirements](#course-requirements).

## Why

A student's course knowledge is spread across hours of Zoom recordings, a syllabus PDF and old
exams. It is hard to know what was actually said, what is left to do, and what the exam really
tests. KitzurHub turns that material into one place you can search, practise and plan from.

## Features

<table>
<tr>
<td width="50%" valign="top">

**Ask the lecture**<br>
Hebrew answers built only from the transcripts, with timestamp links into the lecture. Every quote
is checked against the stored transcript. When the lectures do not cover a question, a short
general answer is clearly labelled as such.

</td>
<td width="50%"><img src="docs/media/ask.png" alt="Ask the lecture: a cited answer"></td>
</tr>
<tr>
<td><img src="docs/media/mock-exam.png" alt="A generated mock exam"></td>
<td valign="top">

**Mock exams in the lecturer's style**<br>
Past exams become an exam template (structure, points, "choose 2 of 3"). New questions follow it,
grounded in the lectures. Keys are checked by deterministic solvers and an independent second
solve, and grading is done by the server, never by AI.

</td>
</tr>
<tr>
<td valign="top">

**Exam radar and lecture analysis**<br>
Each lecture gets a summary by topic (what, why, how, a worked example and a glossary) and
the deadlines it mentions, written in parallel while a live loader shows each step. Practice cards
are written separately, when you ask for them. The radar
collects every "this will be on the exam" moment, each linked to its timestamp.

</td>
<td><img src="docs/media/radar.png" alt="Exam radar: hints from the lectures"></td>
</tr>
</table>

Also included: deadline tracking, practice questions with graphs, tables and formulas, a lecture
added from a YouTube link (its captions become the transcript), and a live `/status` page.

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
| **Tests** | About 3,200 automated tests: pytest (backend, AI service, contracts, evals, repo scripts), Vitest with Testing Library, and Playwright end to end. None calls a paid API. |
| **CI** | [GitHub Actions](.github/workflows/ci.yml) runs [`scripts/check_all.sh`](scripts/check_all.sh) on every PR: tests, Ruff, Biome, typecheck, OpenAPI drift, offline evals, e2e, Docker image builds. |
| **AI evals** | 23 cases over 4 suites, all 21 metrics pass. Recorded live, replayed offline in CI. [Results](evals/README.md#recorded-results-2026-12-16), [model benchmark](docs/benchmarks/2026-12-16-openrouter-model-eval.md). |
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
