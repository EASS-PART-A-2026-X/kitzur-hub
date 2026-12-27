/**
 * Bring the student to the first field marked as wrong inside a block.
 */
import { type RefObject, useEffect, useState } from "react";

const INVALID_FIELD = '[aria-invalid="true"]';

/**
 * Focus and center the first invalid field on request, once the marks are on screen.
 *
 * Developer note: the field is centered because a sticky bar covers the top of the page, where
 * the browser's own scroll on focus may leave it.
 *
 * @param container The block that holds the fields.
 * @returns Call it in the same update that marks the fields.
 */
export function useFirstInvalidFocus(container: RefObject<HTMLElement | null>): () => void {
  const [requests, setRequests] = useState(0);
  useEffect(() => {
    if (requests === 0) return;
    const field = container.current?.querySelector<HTMLElement>(INVALID_FIELD);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ behavior: "instant", block: "center" });
  }, [requests, container]);
  return () => setRequests((count) => count + 1);
}
