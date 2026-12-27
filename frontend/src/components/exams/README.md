# Exam Components (`src/components/exams/`)

RTL UI for exam templates and timed mock exams. Composed by `src/pages/ExamsPage.tsx` and `src/pages/MockExamAttemptPage.tsx`, powered by `src/hooks/useExamTemplate.ts`, `src/hooks/useMockExams.ts`, and `src/hooks/useMockExamAttempt.ts`.

## Template Editor (Stage 3.7)

- `ExamsEmptyState.tsx`: empty state before a template exists (extract from past exams or start a manual blueprint).
- `OfflineExamsNotice.tsx`: notice above every template state while the AI mode is offline: extraction and generation return a fixed example.
- `TemplateExtractProgress.tsx`: live SSE extraction progress card using `JobProgressCard`.
- `TemplateWorkspace.tsx`: draft editing state, dirty tracking, validation issues, and Save / Confirm / Discard / Re-extract / Delete actions; cancelling a new template with edits asks first.
- `TemplateStatusBar.tsx`: status strip (confirmed vs draft badge, duration, points, question count) and actions.
- `TemplateEditor.tsx` and `TemplateRulesEditor.tsx`: duration, cap points, rules list, and questions.
- `TemplateQuestionCard.tsx`, `TemplateQuestionFields.tsx`, `TemplatePartRow.tsx`, `TemplateAnswerFields.tsx`, `TemplateIssueList.tsx`: per-question/part fields and inline validation.

## Mock Exams Hub, Runner, and Results (Stage 3.8b)

- `MockExamHub.tsx`: confirmed-template view combining `TemplateSummaryCard`, collapsible `TemplateWorkspace` (closing it with unsaved edits asks first) and `MockExamGenerateProgress`.
- `TemplateSummaryCard.tsx`: compact confirmed-template summary with the primary "create mock exam" CTA and editor toggle.
- `MockExamGenerateProgress.tsx`: live SSE progress card showing measured per-question facts (question counter, topic, verified/retried/dropped counts) or latest failure.
- `MockExamList.tsx` and `MockExamCard.tsx`: shown in every template state: generated mock exams list with partial-exam badge, attempt history, start/resume/last-result links, and delete confirmation.
- `ExamCover.tsx`: facts, rules and time-up policy before an attempt starts.
- `ExamRunner.tsx` and `ExamRunnerHeader.tsx`: sticky soft countdown timer (warning accent under 15 minutes, non-locking banner at zero), question jump pills, rules popover (phones keep only the timer, submit and pills sticky), `localStorage` draft shared between tabs (`src/hooks/useExamDraft.ts`), and confirmed submit with inline 422 errors.
- `ExamQuestionView.tsx`, `ExamWarnings.tsx`, and `ExamSubmitDialog.tsx`: single-question view reusing `components/practice/` (`StimulusView`, `PartCard`), shared-stimulus label, `choose_k` badge, graph traversal order note, partial-exam warnings, and submit checklist modal.
- `ExamStimuliBlock.tsx` and `ExamPartStimuliToggle.tsx`: a question's stimuli and the per-part toggle to reopen them, in the runner and the results.
- `ExamResults.tsx`, `ExamScoreHero.tsx`, `ExamStudyNext.tsx`, `ExamTopicBreakdown.tsx`, `ExamQuestionResult.tsx`, `ExamQuestionResultHead.tsx`, `ExamQuestionResultActions.tsx`, and `ExamPartActions.tsx`: capped score hero (interim while `src/lib/examOpenPoints.ts` finds rubric parts that can still change the score), biggest topic gaps, per-topic progress bars, immediate rubric self-grading via `PATCH /rubric`, `▶ MM:SS` rewatch links, and one Save to Practice per question.
- `CourseRadarSection.tsx`, `RadarBoard.tsx`, `RadarTopicStrip.tsx`, and `RadarHitRow.tsx`: collapsible course-wide "רמזים למבחן" radar shown in every template state, a filter bar by kind of hint (`../HintFilterBar.tsx`), selectable topic boxes (several at once), and hint cards (`../HintCard.tsx`, shared with the lecture page) with `▶ MM:SS` links into the lecture segment.
