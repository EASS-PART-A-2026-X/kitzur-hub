/**
 * The recovery timeline: each outage as a timed log of what happened, from failure to healthy.
 */
import { useTranslation } from "react-i18next";
import { INCIDENT_STEP, INCIDENT_STEP_TONE } from "../../config/status";
import { formatClockTime } from "../../lib/dates";
import type { Incident, StatusTimeline } from "../../lib/incidents";

/**
 * Render one incident as a log of steps, each beside its time.
 *
 * @param props The incident.
 * @returns The incident card.
 */
function IncidentCard({ incident }: { incident: Incident }) {
  const { t, i18n } = useTranslation();
  const live = incident.closedAt === null;
  const started = incident.steps[0]?.at;
  return (
    <article
      className="kh-incident"
      data-live={live}
      aria-label={t("status.timeline.label", { id: incident.id })}
    >
      <header className="kh-incident-head kh-facts">
        <span>{t("status.timeline.label", { id: incident.id })}</span>
        {live ? (
          <span className="kh-incident-live">{t("status.timeline.live")}</span>
        ) : (
          <span>{t("status.timeline.closed")}</span>
        )}
        {started && (
          <span>
            <time className="kh-num" dir="ltr" dateTime={started.toISOString()}>
              {formatClockTime(started, i18n.language)}
            </time>
          </span>
        )}
      </header>
      <ol className="kh-trace">
        {incident.steps.map((step) => (
          <li
            // One poll adds each kind at most once, so kind plus time is unique.
            key={`${step.kind}-${step.at.getTime()}`}
            className="kh-trace-step"
            data-tone={INCIDENT_STEP_TONE[step.kind]}
          >
            <time className="kh-trace-time kh-num" dir="ltr" dateTime={step.at.toISOString()}>
              {formatClockTime(step.at, i18n.language)}
            </time>
            <span className="kh-trace-label">
              {step.kind === INCIDENT_STEP.JOBS_RECOVERED
                ? t("status.step.jobs_recovered", { count: step.count })
                : t(`status.step.${step.kind}`)}
            </span>
          </li>
        ))}
      </ol>
    </article>
  );
}

/**
 * Render the open incident first, then the closed ones, or a hint when all is quiet.
 *
 * @param props The timeline.
 * @returns The timeline section.
 */
export function RecoveryTimeline({ timeline }: { timeline: StatusTimeline }) {
  const { t } = useTranslation();
  const incidents = timeline.open ? [timeline.open, ...timeline.closed] : timeline.closed;
  return (
    <section className="kh-timeline" aria-label={t("status.timeline.title")}>
      <div className="kh-section-head">
        <h2>{t("status.timeline.title")}</h2>
      </div>
      {incidents.length === 0 ? (
        <p className="kh-muted kh-timeline-empty">{t("status.timeline.empty")}</p>
      ) : (
        incidents.map((incident) => <IncidentCard key={incident.id} incident={incident} />)
      )}
    </section>
  );
}
