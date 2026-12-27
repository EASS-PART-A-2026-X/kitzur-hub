/**
 * The template's status, key facts and actions, above the editor. Explains why Save is
 * disabled right beside the button whenever validation issues exist.
 */
import { Button, Group, UnstyledButton } from "@mantine/core";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { ExamTemplateSpec } from "../../api/types";
import { TEMPLATE_STATUS, type TemplateStatus } from "../../config/exams";
import { formatPoints } from "../../lib/format";
import { formatTemplateIssue } from "../../lib/templateIssues";
import { templateTotalPoints } from "../../lib/templatePoints";
import type { TemplateIssue } from "../../lib/templateValidation";

interface TemplateStatusBarProps {
  status: TemplateStatus;
  spec: ExamTemplateSpec;
  /** The draft differs from what is saved. */
  dirty: boolean;
  /** The problems on screen; while there are any, the draft cannot be saved. */
  issues: readonly TemplateIssue[];
  /** A write is in flight. */
  busy: boolean;
  /** Re-extraction needs at least one past exam. */
  canExtract: boolean;
  onSave: (confirm: boolean) => void;
  onConfirm: () => void;
  onDiscard: () => void;
  onReextract: () => void;
  onDelete: () => void;
}

/**
 * Status badge, facts and the actions that fit the status. When Save is disabled because of
 * validation issues, a plain-language reason sits right next to it.
 *
 * @param props The status, draft, issues, flags and handlers.
 * @returns The status bar.
 */
export function TemplateStatusBar(props: TemplateStatusBarProps) {
  const { status, spec, dirty, issues, busy, canExtract } = props;
  const { t } = useTranslation();
  const reasonId = useId();
  const saved = status !== TEMPLATE_STATUS.UNSAVED;
  const unsaved = dirty || !saved;
  const valid = issues.length === 0;
  const blocked = unsaved && !valid;
  const firstIssue = issues[0] ? formatTemplateIssue(issues[0], t, spec) : "";
  const blockedReason =
    issues.length === 1
      ? t("exams.saveBlockedOne", { issue: firstIssue })
      : t("exams.saveBlockedMany", { count: issues.length, first: firstIssue });

  return (
    <section
      className="kh-template-status"
      data-unsaved={unsaved || undefined}
      aria-label={t("exams.template")}
    >
      <div className="kh-template-status-line">
        <span className={status === TEMPLATE_STATUS.CONFIRMED ? "kh-tag kh-tag-accent" : "kh-tag"}>
          {t(`exams.status.${status}`)}
        </span>
        <p className="kh-facts kh-muted">
          {Number.isFinite(spec.duration_minutes) && (
            <span>{t("exams.facts.duration", { minutes: spec.duration_minutes })}</span>
          )}
          <span>{t("exams.facts.total", { points: formatPoints(templateTotalPoints(spec)) })}</span>
          {Number.isFinite(spec.cap_points) && (
            <span>{t("exams.facts.cap", { points: formatPoints(spec.cap_points) })}</span>
          )}
          <span>{t("exams.facts.questions", { count: spec.questions.length })}</span>
        </p>
      </div>
      {status === TEMPLATE_STATUS.CONFIRMED && !dirty && <p>{t("exams.ready")}</p>}
      <Group gap="md" align="center">
        {unsaved && (
          <Button
            variant="filled"
            disabled={!valid}
            loading={busy}
            aria-describedby={blocked ? reasonId : undefined}
            onClick={() => props.onSave(false)}
          >
            {t("exams.save")}
          </Button>
        )}
        {unsaved && (
          <Button
            variant="default"
            disabled={!valid || busy}
            aria-describedby={blocked ? reasonId : undefined}
            onClick={() => props.onSave(true)}
          >
            {t("exams.saveAndConfirm")}
          </Button>
        )}
        {blocked && (
          <span id={reasonId} role="status" className="kh-error kh-save-reason">
            {blockedReason}
          </span>
        )}
        {!unsaved && status === TEMPLATE_STATUS.DRAFT && (
          <Button variant="filled" loading={busy} onClick={props.onConfirm}>
            {t("exams.confirm")}
          </Button>
        )}
        {unsaved && (
          <UnstyledButton className="kh-text-action" onClick={props.onDiscard}>
            {saved ? t("exams.discard") : t("common.cancel")}
          </UnstyledButton>
        )}
        {saved && (
          <UnstyledButton
            className="kh-text-action kh-template-later"
            disabled={!canExtract || busy}
            onClick={props.onReextract}
          >
            {t("exams.reextract")}
          </UnstyledButton>
        )}
        {saved && (
          <UnstyledButton
            className="kh-text-action kh-template-later"
            disabled={busy}
            onClick={props.onDelete}
          >
            {t("exams.remove")}
          </UnstyledButton>
        )}
      </Group>
    </section>
  );
}
