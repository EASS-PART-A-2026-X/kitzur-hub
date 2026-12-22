# Exam Components (`src/components/exams/`)

Night Studio RTL UI for exam templates and timed mock exams. Composed by `src/pages/ExamsPage.tsx` and `src/pages/MockExamAttemptPage.tsx`, powered by `src/hooks/useExamTemplate.ts`, `src/hooks/useMockExams.ts`, and `src/hooks/useMockExamAttempt.ts`.

## Template Editor (Stage 3.7)

- `ExamsEmptyState.tsx`: empty state before a template exists (extract from past exams or start a manual blueprint).
- `OfflineExamsNotice.tsx`: notice above every template state while the AI mode is offline: extraction and generation return a fixed example.
- `TemplateExtractProgress.tsx`: live SSE extraction progress card using `JobProgressCard`.
- `TemplateWorkspace.tsx`: draft editing state, dirty tracking, validation issues, and Save / Confirm / Discard / Re-extract / Delete actions.
- `TemplateStatusBar.tsx`: status strip (confirmed vs draft badge, duration, points, question count) and actions.
- `TemplateEditor.tsx` and `TemplateRulesEditor.tsx`: duration, cap points, rules list, and questions.
- `TemplateQuestionCard.tsx`, `TemplatePartRow.tsx`, `TemplateAnswerFields.tsx`, `TemplateIssueList.tsx`: per-question/part fields and inline validation.

## Mock Exams Hub, Runner, and Results (Stage 3.8b)

- `MockExamHub.tsx`: confirmed-template landing view combining `TemplateSummaryCard`, collapsible `TemplateWorkspace`, `MockExamGenerateProgress`, and `MockExamList`.
- `TemplateSummaryCard.tsx`: compact confirmed-template summary with the primary "create mock exam" CTA and editor toggle.
- `MockExamGenerateProgress.tsx`: live SSE progress card showing measured per-question facts (question counter, topic, verified/retried/dropped counts) or latest failure.
- `MockExamList.tsx` and `MockExamCard.tsx`: generated mock exams list with partial-exam badge, attempt history, start/resume/last-result links, and delete confirmation.
- `ExamRunner.tsx` and `ExamRunnerHeader.tsx`: sticky soft countdown timer (warning accent under 15 minutes, non-locking banner at zero), question jump pills, rules popover, `localStorage` draft persistence, and confirmed submit with inline 422 errors.
- `ExamQuestionView.tsx`, `ExamWarnings.tsx`, and `ExamSubmitDialog.tsx`: single-question view reusing `components/practice/` (`StimulusView`, `PartCard`), shared-stimulus label, `choose_k` badge, partial-exam warnings, and submit checklist modal.
- `ExamResults.tsx`, `ExamScoreHero.tsx`, `ExamTopicBreakdown.tsx`, `ExamQuestionResult.tsx`, and `ExamPartActions.tsx`: capped score hero, per-topic progress bars, immediate rubric self-grading via `PATCH /rubric`, `▶ MM:SS` rewatch links, and per-part Save to Practice.
- `CourseRadarSection.tsx`, `RadarBoard.tsx`, `RadarTopicStrip.tsx`, and `RadarHitRow.tsx`: collapsible course-wide "זה יהיה במבחן" radar shown in every template state, topic weight chips that filter the flagged lecture moments, and `▶ MM:SS` links into the lecture segment.
