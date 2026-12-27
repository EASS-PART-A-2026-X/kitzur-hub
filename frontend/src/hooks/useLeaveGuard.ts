/**
 * The registry through which open forms hold back a page change until the student answers.
 */
import { createContext, useContext } from "react";
import type { NavigationType } from "react-router";

/** One form with input that a page change would lose. */
export interface LeaveGuard {
  /** Whether this kind of navigation has to wait for `ask`. */
  blocks: (action: NavigationType) => boolean;
  /** Decide about a held navigation: exactly one of the two callbacks must run. */
  ask: (leave: () => void, stay: () => void) => void;
}

/** Where guards sign up while they hold unsaved input. */
interface LeaveGuardRegistry {
  /** Add a guard; the returned function removes it at once. */
  add: (guard: LeaveGuard) => () => void;
}

/** Used outside the router (such as in a component test), where there is no page to leave. */
const NO_PAGES: LeaveGuardRegistry = { add: () => () => undefined };

export const LeaveGuardContext = createContext<LeaveGuardRegistry>(NO_PAGES);

/**
 * Read the registry of the surrounding page frame.
 *
 * @returns The registry, or one that does nothing outside the router.
 */
export function useLeaveGuardRegistry(): LeaveGuardRegistry {
  return useContext(LeaveGuardContext);
}
