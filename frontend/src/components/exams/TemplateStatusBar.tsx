/**
 * The template's status, key facts and actions, above the editor.
 */
import { Button, Group, UnstyledButton } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { ExamTemplateSpec } from "../../api/types";
import { TEMPLATE_STATUS, type TemplateStatus } from "../../config/exams";
import { templateTotalPoints } from "../../lib/templatePoints";

interface TemplateStatusBarProps {
  status: TemplateStatus;
  spec: ExamTemplateSpec;
  /** The draft differs from what is saved. */
  dirty: boolean;
  /** The draft passes the client-side checks. */
  valid: boolean;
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
 * Status badge, facts and the actions that fit the status. Only one action is filled: confirm
 * for a clean draft, save for unsaved changes. A fact whose field is emptied is left out.
 *
 * @param props The status, draft, flags and handlers.
 * @returns The status bar.
 */
export function TemplateStatusBar(props: TemplateStatusBarProps) {
  const { status, spec, dirty, valid, busy, canExtract } = props;
  const { t } = useTranslation();
  const saved = status !== TEMPLATE_STATUS.UNSAVED;
  const unsaved = dirty || !saved;
  return (
    <section className="kh-template-status" aria-label={t("exams.template")}>
      <div className="kh-template-status-line">
        <span className={status === TEMPLATE_STATUS.CONFIRMED ? "kh-tag kh-tag-accent" : "kh-tag"}>
          {t(`exams.status.${status}`)}
        </span>
        <p className="kh-facts kh-muted">
          {Number.isFinite(spec.duration_minutes) && (
            <span>{t("exams.facts.duration", { minutes: spec.duration_minutes })}</span>
          )}
          <span>{t("exams.facts.total", { points: templateTotalPoints(spec) })}</span>
          {Number.isFinite(spec.cap_points) && (
            <span>{t("exams.facts.cap", { points: spec.cap_points })}</span>
          )}
          <span>{t("exams.facts.questions", { count: spec.questions.length })}</span>
        </p>
      </div>
      {status === TEMPLATE_STATUS.CONFIRMED && !dirty && <p>{t("exams.ready")}</p>}
      <Group gap="md">
        {unsaved && (
          <Button
            variant="filled"
            disabled={!valid}
            loading={busy}
            onClick={() => props.onSave(false)}
          >
            {t("exams.save")}
          </Button>
        )}
        {unsaved && (
          <Button variant="default" disabled={!valid || busy} onClick={() => props.onSave(true)}>
            {t("exams.saveAndConfirm")}
          </Button>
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
            className="kh-text-action"
            disabled={!canExtract || busy}
            onClick={props.onReextract}
          >
            {t("exams.reextract")}
          </UnstyledButton>
        )}
        {saved && (
          <UnstyledButton className="kh-text-action" disabled={busy} onClick={props.onDelete}>
            {t("exams.remove")}
          </UnstyledButton>
        )}
      </Group>
    </section>
  );
}
