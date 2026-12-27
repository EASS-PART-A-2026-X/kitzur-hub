/**
 * Constants of the Ask workspace's answer loader (kept apart from constants.ts, which is at its
 * size limit).
 */

/** The stages of preparing an answer, in the order they run. */
export const ASK_STAGE = {
  SEARCH: "search",
  THINK: "think",
  WRITE: "write",
} as const;

/** One stage of preparing an answer. */
export type AskStage = (typeof ASK_STAGE)[keyof typeof ASK_STAGE];

/** The stages in running order, as the loader lists them. */
export const ASK_STAGES: readonly AskStage[] = Object.values(ASK_STAGE);
