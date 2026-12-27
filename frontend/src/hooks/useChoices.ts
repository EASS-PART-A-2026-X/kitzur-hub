/**
 * A multi-select over a list of options, with nothing chosen meaning "no filter".
 */
import { useState } from "react";

interface Choices<T> {
  /** The chosen options, in the options' order. */
  chosen: T[];
  /** Add an option, or remove it when it is already chosen. */
  toggle: (option: T) => void;
  /** Remove every chosen option. */
  clear: () => void;
}

/**
 * Keep which options are chosen.
 *
 * Developer note: a choice whose option left the list (a refetch after another analysis) is
 * ignored, or the list would stay filtered by something no longer on screen to switch off.
 *
 * @param options The options on screen now.
 * @returns The chosen options and how to change them.
 */
export function useChoices<T>(options: readonly T[]): Choices<T> {
  const [picked, setPicked] = useState<readonly T[]>([]);
  return {
    chosen: options.filter((option) => picked.includes(option)),
    toggle: (option) =>
      setPicked((now) =>
        now.includes(option) ? now.filter((other) => other !== option) : [...now, option],
      ),
    clear: () => setPicked([]),
  };
}
