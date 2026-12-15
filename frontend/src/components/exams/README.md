# Exam Components (`src/components/exams/`)

Night Studio RTL UI for viewing, extracting, editing, and confirming a course's `ExamTemplate`. Composed by `src/pages/ExamsPage.tsx` and powered by `src/hooks/useExamTemplate.ts`.

## Where things live

- `ExamsEmptyState.tsx`: empty state shown before a template exists (lets the student extract from past exams or start a manual blueprint).
- `TemplateExtractProgress.tsx`: live SSE extraction progress card using `JobProgressCard` with template-specific step wording.
- `TemplateWorkspace.tsx`: holds draft editing state, dirty tracking, validation issues, and Save / Confirm / Discard / Re-extract / Delete actions.
- `TemplateStatusBar.tsx`: top summary bar (confirmed vs draft badge, duration, total/cap points, question count) and action buttons.
- `TemplateEditor.tsx`: top-level form for duration, cap points, rules (`TemplateRulesEditor.tsx`), and the list of questions.
- `TemplateQuestionCard.tsx`: one question card (topic, mandatory vs `choose_k`, shared stimulus link, reorder/delete, and its parts).
- `TemplatePartRow.tsx` and `TemplateAnswerFields.tsx`: one part (and optional 1-level sub-parts) with points, pattern, stimulus kind, answer type, and solver-locked final format.
- `TemplateIssueList.tsx`: inline Hebrew validation list mirroring `ExamTemplateSpec` rules from `src/lib/templateValidation.ts`.
