/**
 * The AI mode switch in the side column: shows whether runs use live models or the offline demo.
 */
import { Switch } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { AIMODE } from "../api/generated";
import type { AIModeStatus } from "../api/types";
import { useAIMode, useSetAIMode } from "../hooks/useAIMode";
import { useNotify } from "../hooks/useNotify";

/**
 * Render the AI mode status with its one-click switch.
 *
 * Developer note: this is a control in the side column of every page, not a data view, so a
 * loading or failed read shows one quiet line instead of QueryState's skeleton and retry block,
 * which would push the status link out of the column while the AI service restarts.
 *
 * @returns The status row.
 */
export function AIModeToggle() {
  const { t } = useTranslation();
  const mode = useAIMode();
  if (!mode.data) {
    return (
      <div className="kh-ai-mode" data-down={mode.isError || undefined}>
        <span className="kh-ai-dot" aria-hidden />
        <span className="kh-ai-text kh-muted">
          {mode.isError ? t("aiMode.unavailable") : t("common.loading")}
        </span>
      </div>
    );
  }
  return <AIModeSwitch status={mode.data} />;
}

/**
 * The loaded mode and its switch, or one plain line when the server only runs the demo: a student
 * cannot change that, so a locked switch would only raise a question.
 *
 * @param props The current mode status.
 * @returns The status row.
 */
function AIModeSwitch({ status }: { status: AIModeStatus }) {
  const { t } = useTranslation();
  const setMode = useSetAIMode();
  const notify = useNotify();
  const live = status.mode === AIMODE.LIVE;

  /** Switch to the other mode; the row then shows the mode the server reports back. */
  const toggle = () =>
    setMode.mutate(live ? AIMODE.OFFLINE : AIMODE.LIVE, { onError: notify.error });

  if (!live && !status.can_go_live) {
    return (
      <div className="kh-ai-mode" data-mode={status.mode}>
        <span className="kh-ai-dot" aria-hidden />
        <span className="kh-ai-text kh-muted">{t("aiMode.demoOnly")}</span>
      </div>
    );
  }
  return (
    <div className="kh-ai-mode" data-mode={status.mode}>
      <span className="kh-ai-dot" aria-hidden />
      <span className="kh-ai-text">
        <span className="kh-ai-label">{t("aiMode.label")}</span>
        <span className="kh-ai-value">{t(`aiMode.modes.${status.mode}`)}</span>
      </span>
      <span className="kh-ai-switch">
        <Switch
          checked={live}
          disabled={setMode.isPending}
          onChange={toggle}
          aria-label={t("aiMode.modes.live")}
        />
      </span>
    </div>
  );
}
