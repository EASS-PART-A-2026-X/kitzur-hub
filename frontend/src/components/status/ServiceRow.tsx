/**
 * One part of the system on the status page: a ruled row with its name, its state and facts.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ServiceState } from "../../config/status";

interface ServiceRowProps {
  label: string;
  state: ServiceState;
  children?: ReactNode;
}

/**
 * Render a service row. The state is written out, and colored only as a second cue.
 *
 * @param props Service name, state and facts.
 * @returns The row, a named region.
 */
export function ServiceRow({ label, state, children }: ServiceRowProps) {
  const { t } = useTranslation();
  return (
    <section className="kh-service" data-state={state} aria-label={label}>
      <h2 className="kh-service-name">{label}</h2>
      <p className="kh-service-state">{t(`status.state.${state}`)}</p>
      {children && <p className="kh-service-facts kh-facts">{children}</p>}
    </section>
  );
}
