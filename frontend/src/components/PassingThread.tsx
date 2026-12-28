/**
 * Three hairline threads that cross the page background every few seconds, each time from
 * different places. Decoration only: hidden from screen readers and off with reduced motion.
 */
import { useReducedMotion } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { THREAD_PATH_LENGTH, THREADS_PER_PASS } from "../config/thread";
import { useBackgroundThread } from "../hooks/useLocalMemory";
import { threadPath, threadPause } from "../lib/thread";

/**
 * Render the threads unless the user turned it off or prefers reduced motion.
 *
 * @returns The background layer, or nothing.
 */
export function PassingThread() {
  const { shown } = useBackgroundThread();
  const reducedMotion = useReducedMotion();
  return shown && !reducedMotion ? <ThreadLayer /> : null;
}

/**
 * The layer that waits, draws one pass, and waits again.
 *
 * @returns The layer, empty between passes.
 */
function ThreadLayer() {
  const layer = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<string[]>([]);

  useEffect(() => {
    if (paths.length > 0) return;
    const timer = window.setTimeout(() => {
      if (!layer.current) return;
      // Measured per pass, so a resized window or a collapsed sidebar needs no listener.
      const { left, width } = layer.current.getBoundingClientRect();
      const area = { left, top: 0, width, height: window.innerHeight };
      setPaths(Array.from({ length: THREADS_PER_PASS }, () => threadPath(area)));
    }, threadPause());
    return () => window.clearTimeout(timer);
  }, [paths]);

  return (
    <div ref={layer} className="kh-thread" aria-hidden>
      {paths.length > 0 && (
        <svg className="kh-thread-canvas" aria-hidden>
          {paths.map((path) => (
            <path
              key={path}
              className="kh-thread-line"
              d={path}
              pathLength={THREAD_PATH_LENGTH}
              // The last thread starts last, so its end is the end of the pass.
              onAnimationEnd={path === paths.at(-1) ? () => setPaths([]) : undefined}
            />
          ))}
        </svg>
      )}
    </div>
  );
}
