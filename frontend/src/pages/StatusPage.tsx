/**
 * System status: live health of the backend, the AI service and the job queue, and how the
 * system recovered from each outage. It only observes; nothing here can break the system.
 */
import { Button } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { JobsHealth } from "../api/types";
import { RecoveryTimeline } from "../components/status/RecoveryTimeline";
import { ServiceRow } from "../components/status/ServiceRow";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { SERVICE_STATE, type ServiceState, STATUS_POLL_SECONDS } from "../config/status";
import { useSystemStatus } from "../hooks/useSystemStatus";
import { formatClockTime } from "../lib/dates";
import { overallState } from "../lib/incidents";

/** The headline per overall state; literal keys, so the locale file type-checks them. */
const VERDICT_KEY = {
  [SERVICE_STATE.UP]: "status.verdict.up",
  [SERVICE_STATE.DEGRADED]: "status.verdict.degraded",
  [SERVICE_STATE.DOWN]: "status.verdict.down",
  [SERVICE_STATE.UNKNOWN]: "status.verdict.unknown",
} as const satisfies Record<ServiceState, string>;

/**
 * Render the queue facts: depth against the limit, running jobs, workers, and the oldest wait
 * when something waits.
 *
 * @param props Queue health.
 * @returns The facts as spans, separated by the shared dot style.
 */
function QueueFacts({ jobs }: { jobs: JobsHealth }) {
  const { t } = useTranslation();
  const wait = jobs.oldest_queued_seconds;
  return (
    <>
      <span>
        <span className="kh-num" dir="ltr">{`${jobs.queued}/${jobs.queue_max}`}</span>{" "}
        {t("status.queue.queued")}
      </span>
      <span>
        <span className="kh-num">{jobs.running}</span> {t("status.queue.running")}
      </span>
      <span>
        <span className="kh-num">{jobs.workers_alive}</span> {t("status.queue.workers")}
      </span>
      {wait !== null && (
        <span>
          {t("status.queue.oldestWait")}{" "}
          <span className="kh-num">{t("status.queue.seconds", { count: Math.round(wait) })}</span>
        </span>
      )}
    </>
  );
}

/**
 * Render the status page: a one-line verdict, a ruled row per service, and the timeline.
 *
 * @returns The page.
 */
export function StatusPage() {
  const { t, i18n } = useTranslation();
  const { latest, states, timeline } = useSystemStatus();
  const overall = overallState(states);
  const unknown = SERVICE_STATE.UNKNOWN;
  return (
    <div className="kh-status">
      <header className="kh-status-head">
        <div className="kh-section-head">
          <div className="kh-eyebrow kh-facts">
            <h1 className="kh-status-title">{t("status.title")}</h1>
            {latest && (
              <span>
                {t("status.checkedAt")}
                <time className="kh-num" dir="ltr">
                  {formatClockTime(latest.at, i18n.language)}
                </time>
              </span>
            )}
          </div>
          <Button
            component={Link}
            to={ROUTES.home}
            variant="default"
            leftSection={<IconArrowRight size={ICON_SIZE.TEXT} aria-hidden />}
          >
            {t("status.back")}
          </Button>
        </div>
        <p className="kh-status-verdict" data-state={overall} role="status">
          {t(VERDICT_KEY[overall])}
        </p>
        <p className="kh-status-intro">{t("status.intro", { seconds: STATUS_POLL_SECONDS })}</p>
      </header>
      <div className="kh-services">
        <ServiceRow label={t("status.tiles.backend")} state={states?.backend ?? unknown}>
          {latest?.backend && (
            <span>
              {t("status.bootedAt")}
              <time className="kh-num" dir="ltr">
                {formatClockTime(new Date(latest.backend.started_at), i18n.language)}
              </time>
            </span>
          )}
        </ServiceRow>
        <ServiceRow label={t("status.tiles.ai")} state={states?.ai ?? unknown} />
        <ServiceRow label={t("status.tiles.jobs")} state={states?.jobs ?? unknown}>
          {latest?.jobs && <QueueFacts jobs={latest.jobs} />}
        </ServiceRow>
      </div>
      <RecoveryTimeline timeline={timeline} />
    </div>
  );
}
