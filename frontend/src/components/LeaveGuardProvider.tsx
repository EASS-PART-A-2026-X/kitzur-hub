/**
 * Holds back a page change, browser Back included, while a form below has unsaved input.
 */
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { useBlocker } from "react-router";
import { type LeaveGuard, LeaveGuardContext } from "../hooks/useLeaveGuard";

/** React Router's name for a navigation that waits for an answer. */
const BLOCKED = "blocked";

/**
 * Provide the guard registry and the app's only router blocker.
 *
 * Developer note: the router runs a single blocker at a time, and several dialogs can be mounted
 * together. So they sign up here instead, and the newest guard asks the one question.
 *
 * @param props The routed content.
 * @returns The content inside the registry.
 */
export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const guards = useRef<LeaveGuard[]>([]);
  const registry = useMemo(
    () => ({
      add: (guard: LeaveGuard) => {
        guards.current = [...guards.current, guard];
        return () => {
          guards.current = guards.current.filter((other) => other !== guard);
        };
      },
    }),
    [],
  );
  // A change of only the search or hash keeps the page, and with it the form.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation, historyAction }) =>
      currentLocation.pathname !== nextLocation.pathname &&
      guards.current.some((guard) => guard.blocks(historyAction)),
  );

  useEffect(() => {
    if (blocker.state !== BLOCKED) return;
    const guard = guards.current.at(-1);
    if (guard) guard.ask(blocker.proceed, blocker.reset);
    else blocker.proceed();
  }, [blocker]);

  return <LeaveGuardContext value={registry}>{children}</LeaveGuardContext>;
}
