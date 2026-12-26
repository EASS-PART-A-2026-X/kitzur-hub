/**
 * The soft exam clock: seconds left, ticking once a second.
 */
import { useEffect, useState } from "react";
import { EXAM_TICK_MS } from "../config/exams";
import { secondsLeft } from "../lib/mockExam";
import { serverNow } from "../lib/serverClock";

/**
 * Count down from the server's start time to the end of the exam, by the server's clock.
 *
 * @param startedAt When the server started the attempt (ISO instant).
 * @param durationMinutes The exam's length.
 * @returns Whole seconds left, negative once time is up.
 */
export function useExamClock(startedAt: string, durationMinutes: number): number {
  const [now, setNow] = useState(serverNow);
  const left = secondsLeft(startedAt, durationMinutes, now);
  const running = left > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(serverNow()), EXAM_TICK_MS);
    return () => clearInterval(timer);
  }, [running]);
  return left;
}
