/**
 * Pure helpers for submitted mock exam results and reachable part stimuli.
 */
import { ANSWER_TYPE } from "../api/generated";
import type {
  MockExamAttemptDetail,
  MockExamQuestion,
  PartGrounding,
  PartResult,
  PracticePart,
  QuestionGradeResult,
  RubricAnswer,
  Stimulus,
} from "../api/types";
import { STUDY_NEXT_MAX_GAPS } from "../config/exams";
import { roundPoints, ungradedByTopic } from "./examOpenPoints";
import { EMPTY_DRAFT, leafParts, type PartDraft } from "./practice";

/** One optimistic rubric toggle waiting on the server's regraded attempt. */
export interface PendingTick {
  partId: string;
  ticked: string[];
}

/** One topic gap for the "what to study next" section. */
interface StudyGap {
  topic: string;
  lostPoints: number;
  /** Best available lecture moment for this topic, if grounded. */
  grounding: PartGrounding | null;
}

/**
 * Tell whether a grounding carries a usable lecture link.
 *
 * @param grounding Part grounding, if any.
 * @returns True when lecture id, segment index and timestamp are all present.
 */
function hasLectureMoment(grounding: PartGrounding | null | undefined): grounding is PartGrounding {
  return (
    grounding?.lecture_id != null && grounding.segment_index != null && Boolean(grounding.timestamp)
  );
}

/**
 * Tell whether a graded leaf part really lost points of the score.
 *
 * @param result The leaf's result, if present.
 * @returns False for a part left out by "choose k" or still waiting for self-grading.
 */
function isMissed(result: PartResult | undefined): boolean {
  if (!result?.counted) return false;
  const awaiting = result.answer_type === ANSWER_TYPE.RUBRIC && !result.answered;
  return !awaiting && result.earned < result.points;
}

/**
 * Pick the most relevant lecture moment for a topic: the first counted part that lost points,
 * falling back to any grounded part under the same topic.
 *
 * Developer note: only leaves are graded. A missed sub-part uses its own moment, or its parent's
 * when it has none, so a parent's grounding never hides the sub-part that was really missed.
 *
 * @param attempt The submitted attempt.
 * @param topic The topic name.
 * @returns The chosen grounding, or null when none exists.
 */
function topicGrounding(attempt: MockExamAttemptDetail, topic: string): PartGrounding | null {
  const resultsByQuestion = new Map(
    attempt.question_results.map((q) => [
      q.question_id,
      new Map(q.part_results.map((part) => [part.part_id, part])),
    ]),
  );
  let fallback: PartGrounding | null = null;
  for (const question of attempt.exam.questions) {
    if (question.topic !== topic) continue;
    const partResults = resultsByQuestion.get(question.id);
    for (const part of question.parts) {
      for (const leaf of leafParts([part])) {
        const grounding = [leaf.grounding, part.grounding].find(hasLectureMoment);
        if (!grounding) continue;
        if (isMissed(partResults?.get(leaf.id))) return grounding;
        fallback ??= grounding;
      }
    }
  }
  return fallback;
}

/**
 * Compute up to `limit` biggest topic gaps ordered by really-lost points descending,
 * excluding open points of ungraded rubric parts.
 *
 * @param attempt The submitted attempt.
 * @param limit Maximum gaps to return.
 * @returns Ranked topic gaps with their lecture moments.
 */
export function studyNextGaps(
  attempt: MockExamAttemptDetail,
  limit: number = STUDY_NEXT_MAX_GAPS,
): StudyGap[] {
  const openByTopic = ungradedByTopic(attempt);
  return attempt.topic_scores
    .map((score) => {
      const openPoints = openByTopic.get(score.topic)?.openPoints ?? 0;
      return {
        topic: score.topic,
        lostPoints: roundPoints(Math.max(0, score.max_points - score.earned_points - openPoints)),
        grounding: topicGrounding(attempt, score.topic),
      };
    })
    .filter((gap) => gap.lostPoints > 0)
    .sort((a, b) => b.lostPoints - a.lostPoints)
    .slice(0, limit);
}

/**
 * The stimuli a part names, itself or through a sub-part.
 *
 * @param question The exam question.
 * @param part A top-level part of the question.
 * @returns The named stimuli in display order, empty when the part names none.
 */
export function namedStimuli(question: MockExamQuestion, part: PracticePart): Stimulus[] {
  const refs = new Set([part, ...leafParts([part])].flatMap((item) => item.stimulus_refs ?? []));
  return [...question.shared_stimuli, ...question.stimuli].filter(({ id }) => refs.has(id));
}

/**
 * The stimuli of a question that none of its parts names, so they belong to all of it.
 *
 * @param question The exam question.
 * @returns Those stimuli in display order.
 */
export function generalStimuli(question: MockExamQuestion): Stimulus[] {
  const named = new Set(question.parts.flatMap((part) => namedStimuli(question, part)));
  return [...question.shared_stimuli, ...question.stimuli].filter((item) => !named.has(item));
}

/**
 * Resolve the stimuli relevant to one top-level part.
 *
 * When the part or any of its sub-parts declares `stimulus_refs`, only those stimuli are
 * returned; otherwise all shared and own stimuli of the question are returned so the student
 * can always pull up a graph or table from the part.
 *
 * @param question The exam question.
 * @param part A top-level part of the question.
 * @returns Relevant stimuli in display order.
 */
export function partStimuliFor(question: MockExamQuestion, part: PracticePart): Stimulus[] {
  const named = namedStimuli(question, part);
  return named.length > 0 ? named : [...question.shared_stimuli, ...question.stimuli];
}

/**
 * Rebuild the immutable choice and final drafts the student submitted for one question.
 *
 * @param answers Submitted answers for the question.
 * @returns Drafts by part id.
 */
export function submittedDrafts(
  answers: MockExamAttemptDetail["answers"][number] | undefined,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = {};
  for (const answer of answers ?? []) {
    const draft = { ...EMPTY_DRAFT };
    if (answer.answer_type === ANSWER_TYPE.CHOICE) draft.chosen = answer.chosen_index;
    else if (answer.answer_type === ANSWER_TYPE.FINAL) draft.value = answer.value;
    drafts[answer.part_id] = draft;
  }
  return drafts;
}

/**
 * Merge server rubric ticks (and any in-flight optimistic toggle) onto the submitted drafts.
 *
 * @param base Immutable choice and final drafts.
 * @param results Graded part results by part id.
 * @param pending In-flight rubric toggle, if any.
 * @returns Complete drafts by part id.
 */
export function mergedDrafts(
  base: Record<string, PartDraft>,
  results: Record<string, PartResult>,
  pending: PendingTick | null,
): Record<string, PartDraft> {
  const drafts: Record<string, PartDraft> = { ...base };
  for (const result of Object.values(results)) {
    if (result.answer_type !== ANSWER_TYPE.RUBRIC) continue;
    const ticked = pending?.partId === result.part_id ? pending.ticked : (result.ticked ?? []);
    drafts[result.part_id] = { ...EMPTY_DRAFT, ticked };
  }
  return drafts;
}

/**
 * Build rubric answers for every rubric part of a question that has not been graded yet.
 *
 * @param graded The question's graded result, if present.
 * @param drafts Current drafts by part id.
 * @returns Rubric answers ready for `PATCH /rubric`.
 */
export function ungradedRubricAnswers(
  graded: QuestionGradeResult | undefined,
  drafts: Record<string, PartDraft>,
): RubricAnswer[] {
  return (graded?.part_results ?? [])
    .filter((part) => part.answer_type === ANSWER_TYPE.RUBRIC && !part.answered)
    .map((part) => ({
      answer_type: ANSWER_TYPE.RUBRIC,
      part_id: part.part_id,
      ticked: drafts[part.part_id]?.ticked ?? [],
    }));
}
