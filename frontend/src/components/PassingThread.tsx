/**
 * One hairline thread that crosses the page background every few seconds, each time from a
 * different place. Decoration only: hidden from screen readers and off with reduced motion.
 */
import { useReducedMotion } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { THREAD_PATH_LENGTH } from "../config/thread";
import { useBackgroundThread } from "../hooks/useLocalMemory";
import { threadPath, threadPause } from "../lib/thread";

/**
 * Render the thread unless the user turned it off or prefers reduced motion.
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
  const [path, setPath] = useState<string | null>(null);

  useEffect(() => {
    if (path !== null) return;
    const timer = window.setTimeout(() => {
      if (!layer.current) return;
      // Measured per pass, so a resized window or a collapsed sidebar needs no listener.
      const { left, width } = layer.current.getBoundingClientRect();
      setPath(threadPath({ left, top: 0, width, height: window.innerHeight }));
    }, threadPause());
    return () => window.clearTimeout(timer);
  }, [path]);

  return (
    <div ref={layer} className="kh-thread" aria-hidden>
      {path !== null && (
        <svg className="kh-thread-canvas" aria-hidden>
          <path
            className="kh-thread-line"
            d={path}
            pathLength={THREAD_PATH_LENGTH}
            onAnimationEnd={() => setPath(null)}
          />
        </svg>
      )}
    </div>
  );
}
