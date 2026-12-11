# Night Studio: Kitzur Hub redesign

Date: 2026-12-10. Owner: Gitam. Status: approved by the owner on 2026-12-10.
Canvas (mockups and research): https://claude.ai/artifact/Vrj9zQuS3HSmjpM5fg6fH9

## Intent
The owner dislikes the current UI (stock Mantine, `primaryColor: "indigo"`, card grids, stat tiles). The whole
app must avoid anything that reads as AI-generated. The redesign serves two audiences, in this order:

1. **The 5-minute English-narrated EX3 demo video** for graders. It must look deliberate and finished on a
   1080p screen recording. This audience comes first.
2. **Students** (the owner and classmates) using it through the semester and in the last days before an exam.

Guiding line from the lecturer, adopted by the owner: "1 perfect feature is a lot better than 10 bad ones."
Whatever does not serve the demo story is removed or kept plain.

## The demo story (the full loop, chosen by the owner)
One continuous story: Ask, then Lecture, then Mock exam, then Results, then back to the Lecture.

| Time | Screen | What the grader sees |
|---|---|---|
| 0:00 | Desk (home) | "Algorithms 1 (demo)", days to the exam, one next step |
| 0:30 | Ask | A Hebrew question; the answer quotes the lecturer with "▶ 34:12" sources |
| 1:15 | Lecture page | Opens at 34:12, that segment current; radar marks on the lecture timeline |
| 1:45 | Generation | Mock exam job, a ledger of real stored events (segments, questions saved) |
| 2:15 | Exam | Cover page (time, rules, points), Q1 scenario, timer, answers by type |
| 3:30 | Results | Per part and per topic; weakest topic named |
| 4:15 | Loop back | A missed part's "rewatch 34:10" link opens the Lecture page at that moment |
| 4:45 | Close | Desk again |

Timings are a proposal (my call), to be tuned when recording.

## Goals
- Six demo screens polished to the standard of the canvas mockup: Desk, Ask, Lecture page, Generation
  ledger, Exam, Results.
- Every other screen (tasks, materials, course and lecture editing, practice setup) uses the same tokens and
  components, plain, never off-style.
- The lecturer's words are the visual hero on every screen where they appear.

## Non-goals
- Daily 10 phone flow, topic map, Cmd+K redesign: not in the demo; restyle only if time is left.
- Light mode: not for the demo (see Dark and light).
- A new component library or framework.

## Anti-goals (failure even if it works)
- Any tell from the ban list below appears on a demo screen.
- The UI looks like a Spotify or Linear clone. We borrow structure and restraint, never their exact
  colours, pills, glow or branding.
- Fake progress of any kind (already a 3.3 rule).
- Text a grader cannot read in a 1080p recording (body under 14px, contrast under 4.5:1).

## Approaches considered
| | Approach | Trade-off | Outcome |
|---|---|---|---|
| 1 | Study desk: light paper, ink lines, serif quotes, Rashi-script commentary, Talmud page layout | Most distinctive, never mistaken for a template; less "premium" at first glance on video | Not chosen |
| 2 | Night studio: dark-first, lectures as a playlist, the lecturer's quote as "now playing", one yellow accent | Instantly premium on video and close to the owner's references (Linear, Spotify, Claude, Peerlist); risks drifting into the generic dark look | **Chosen by the owner** |
| 3 | Split: dark chrome, white reading pages | Two systems to keep consistent, contrast jumps on video | Dropped |

Both 1 and 2 were drawn side by side on the canvas before the choice.

## Guardrails against the generic dark look (my calls)
The direction-2 mockup itself drifted in two places; these rules correct it:
- Radius 4px on panels, inputs and buttons. No pill buttons (the mockup's yellow pill becomes a 4px rectangle).
- No shadows, no glow, no gradients, no blur. Depth comes only from three ground shades.
- Yellow is the only accent and means "current" or "on the exam" (timestamps of the current segment, radar
  marks, the one primary button). Never decorative.
- Red is for errors, wrong answers and the timer's last 10 minutes only.
- No icons without a text label; no emoji; no sparkle or "magic" for AI features.

## Visual system
**Colours** (tokens; names are the builder's call):

| Role | Value | Use |
|---|---|---|
| ground | `#131416` | Page behind panels |
| surface | `#1B1C1F` | Panels |
| raised | `#2A2B2F` | Current row, hover, dividers |
| line strong | `#3A3B40` | Input borders |
| text | `#ECE8E1` | Body and headings (warm off-white) |
| text muted | `#A3A09A` | Secondary text, timestamps not current |
| accent | `#F2D94E` | Current item, radar, primary button (dark text on it) |
| error | a red that passes 4.5:1 on surface | Wrong, overdue, timer end; exact value is the builder's call |

**Type:** Frank Ruhl Libre 900 for the lecturer's quotes only; IBM Plex Sans Hebrew (400/500/600/700) for all
UI and headings; IBM Plex Mono for timestamps, counts, points and the timer. Fonts are self-hosted through
`@fontsource` packages, not a Google Fonts link (the app runs in Docker and must work offline). My call.

**Layout:** a three-part frame like the mockup. Course lectures as a numbered list on the start side (the
"playlist"), the main panel in the middle, a context panel on the end side (Ask, sources, summary). At phone
width the panels stack. Panels sit on the ground with an 8px gap.

**Signature elements:**
- **Lecture timeline:** a thin bar of the lecture's length with yellow marks at radar moments. Positions come
  from real segment times.
- **Now playing quote:** the current segment's text in Frank Ruhl 900, large, with "▶ 34:12 · המרצה".
- **Transcript as tracks:** rows of timestamp + text; the current row raised.
- **Generation ledger:** a list of stored `JobEvent` rows with their measured facts, newest last, monospace
  numbers. No bar unless a real "done of total" exists.

## Dark and light
Dark only for the demo, and it replaces today's light UI for everyone (no toggle in EX3). All colours go
through tokens from day one so light mode can be added later without touching components. If time allows
after the demo screens, a light variant is designed on the canvas first. Recorded in `docs/decisions.md` when
this document is approved; the backlog line "dark mode, not in EX3" is updated then. My call, based on the
owner's "if it makes things more complicated, leave that aside".

## If the radar slips (my call)
The lecture timeline marks only real moments. Until 3.10 ships it marks the segments cited by Ask answers
and the segments a mock exam question is grounded in; radar hits are added when they exist. With no marks
the bar still shows the lecture length and the current position. Nothing is invented to fill it.

## Navigation (owner's decision)
- The start-side column is the course: a course switcher at the top, the lectures as a numbered list (the
  "playlist"), then links to Tasks, Materials, Practice and Mock exam.
- The Desk is one course's home. The app opens on the last course visited. The course card grid is removed;
  creating and switching courses lives in the switcher.
- Tabs on the course page go away: each section is a route reached from the side column.

## The Desk's next step (owner's decision)
A deterministic rule on existing data, no AI and no new backend work:
1. A task due within 3 days, or overdue.
2. Otherwise the newest lecture not yet opened.
3. Otherwise "start a mock exam".
"Not yet opened" needs a stored last-opened time per lecture; how it is stored is the builder's call.

## Order of work (owner's decision on timing)
1. All demo screens are drawn on the canvas first (my call), so the frame and components are built once.
2. A new stage 3.3c runs now, in its own worktree: tokens, fonts, the three-part frame and navigation, the
   Desk, and restyling every existing screen. It does not wait for 3.8.
3. Stages 3.4 onward build their screens directly in this system.

## Hebrew and the video
UI stays Hebrew (owner's choice); narration is English. Timestamps, points, grades and counts use Latin digits
in monospace so a non-Hebrew grader can follow them. Existing RTL rules in `AGENTS.md` apply unchanged.

## Ban list (enforced in review)
Mantine `indigo` or any violet; gradients; shadows or glow; pill buttons; equal card grids; stat tile rows
without a comparison and an action; skeleton shimmer or estimated percentages; centered empty states with a
big grey icon; more than one accent-filled button per screen; emoji or unlabeled icons; Inter, Heebo,
Assistant or Rubik.

## Constraints
- Mantine 9 stays: restyled through `createTheme` and CSS variables, so tests, RTL and `QueryState` keep
  working. My call.
- Frontend rules in `AGENTS.md` (layers, i18n keys, `dirOf`, no `any`, JSDoc) apply to every change.
- EX3 is due 11 Jan 2027. The redesign must not delay stages 3.4 to 3.8, which the demo depends on.
- Screens that depend on unbuilt stages (Ask: 3.4, Exam and Results: 3.5 to 3.8, Generation: 3.7/3.8) get
  their design now and their implementation inside those stages.

## Left to the builder
Token names; exact spacing scale; the error red; how the existing Mantine components map onto the tokens;
the phone-width stacking details; the order of restyling non-demo screens.

## Next
1. Owner approves this document.
2. Draw the remaining demo screens on the canvas in this system (Desk, Generation ledger, Exam, Results)
   and correct the Lecture mockup to the guardrails.
3. Implementation plan: a theme stage (tokens, fonts, frame, restyle existing screens), then each demo
   screen inside its feature stage. Recorded in `docs/plan.md` and `docs/decisions.md` once approved.
