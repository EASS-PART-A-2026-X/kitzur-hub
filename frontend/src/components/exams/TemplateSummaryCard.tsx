/**
 * The confirmed template in a few facts, with the action that writes a mock exam from it.
 */
import { Button, Group, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { ExamTemplatePublic } from "../../api/types";
import { formatPoints } from "../../lib/format";

interface TemplateSummaryCardProps {
  template: ExamTemplatePublic;
  /** A generation is running or starting, so another cannot start. */
  generating: boolean;
  /** The template editor is open below. */
  editing: boolean;
  onGenerate: () => void;
  onToggleEdit: () => void;
}

/**
 * Status, duration, question count and cap, the "create a mock exam" action, and the toggle
 * that opens the template editor. When the editor is expanded below, its own status bar shows
 * the live template facts, so this card hides the duplicate summary block.
 *
 * @param props The template, flags and handlers.
 * @returns The summary card.
 */
export function TemplateSummaryCard({
  template,
  generating,
  editing,
  onGenerate,
  onToggleEdit,
}: TemplateSummaryCardProps) {
  const { t } = useTranslation();
  const { spec } = template;
  return (
    <section
      className={editing ? undefined : "kh-template-status"}
      aria-label={t("exams.mock.summary")}
    >
      {!editing && (
        <>
          <div className="kh-template-status-line">
            <span className="kh-tag kh-tag-accent">{t("exams.status.confirmed")}</span>
            <p className="kh-facts kh-muted">
              <span>{t("exams.facts.duration", { minutes: spec.duration_minutes })}</span>
              <span>{t("exams.facts.questions", { count: spec.questions.length })}</span>
              <span>{t("exams.facts.cap", { points: formatPoints(spec.cap_points) })}</span>
            </p>
          </div>
          <p>{t("exams.ready")}</p>
        </>
      )}
      <Group gap="md">
        <Button variant="filled" loading={generating} onClick={onGenerate}>
          {t("exams.mock.generate")}
        </Button>
        <UnstyledButton className="kh-text-action" aria-expanded={editing} onClick={onToggleEdit}>
          {editing ? t("exams.mock.closeEditor") : t("exams.mock.editTemplate")}
        </UnstyledButton>
      </Group>
    </section>
  );
}
