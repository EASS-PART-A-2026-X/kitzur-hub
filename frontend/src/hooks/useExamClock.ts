/**
 * The soft exam clock: seconds left, ticking once a second.
 */
import { useEffect, useState } from "react";
import { EXAM_TICK_MS } from "../config/exams";
import { secondsLeft } from "../lib/mockExam";

/**
 * Count down from the server's start time to the end of the exam.
 *
 * @param startedAt When the server started the attempt (ISO instant).
 * @param durationMinutes The exam's length.
 * @returns Whole seconds left, negative once time is up.
 */
export function useExamClock(startedAt: string, durationMinutes: number): number {
  const [now, setNow] = useState(() => Date.now());
  const left = secondsLeft(startedAt, durationMinutes, now);
  const running = left > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), EXAM_TICK_MS);
    return () => clearInterval(timer);
  }, [running]);
  return left;
}
