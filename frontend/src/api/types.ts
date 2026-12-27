/**
 * Friendly names for the generated schema types. Components import from here,
 * never from schema.d.ts directly.
 */
import type { Readable } from "openapi-typescript-helpers";
import type { components } from "./schema";

type Schemas = components["schemas"];

export type Course = Schemas["CoursePublic"];
export type CourseCreate = Schemas["CourseCreate"];
export type CourseUpdate = Schemas["CourseUpdate"];

export type Task = Schemas["TaskPublic"];
export type TaskCreate = Schemas["TaskCreate"];
export type TaskUpdate = Schemas["TaskUpdate"];
export type TaskKind = Schemas["TaskKind"];
export type TaskStatus = Schemas["TaskStatus"];

export type Lecture = Schemas["LecturePublic"];
export type LectureDetail = Schemas["LectureDetail"];
export type LectureUpdate = Schemas["LectureUpdate"];
export type Segment = Schemas["Segment"];
export type LinkImportReason = Schemas["LinkImportReason"];
export type LectureAnalysis = Schemas["LectureAnalysisPublic"];
export type LectureSummary = Schemas["LectureSummaryPublic"];
export type SummarySection = Schemas["SummarySection"];
export type SummaryExample = Schemas["SummaryExample"];
export type SummaryFlow = Schemas["SummaryFlow"];
export type GlossaryTerm = Schemas["GlossaryTerm"];
export type ClassQuestion = Schemas["ClassQuestion"];
export type LecturerNoteGroup = Schemas["LecturerNoteGroup"];
export type SelfCheckItem = Schemas["SelfCheckItem"];
export type RadarHit = Schemas["RadarHitPublic"];

export type Material = Schemas["MaterialPublic"];
export type MaterialDetail = Schemas["MaterialDetail"];
export type MaterialKind = Schemas["MaterialKind"];
export type MaterialUpdate = Schemas["MaterialUpdate"];
export type ExamTerm = Schemas["ExamTerm"];

export type ExamTemplateState = Schemas["ExamTemplateState"];
export type ExamTemplatePublic = Schemas["ExamTemplatePublic"];
export type ExamTemplateSpec = Schemas["ExamTemplateSpec-Input"];
export type ExamTemplatePut = Schemas["ExamTemplatePut"];
export type TemplateQuestion = Schemas["TemplateQuestion-Input"];
export type TemplatePart = Schemas["TemplatePart-Input"];
export type SolverKind = Schemas["SolverKind"];
export type StimulusKind = Schemas["StimulusKind"];

export type PracticeQuestion = Schemas["QuestionPublic"];
export type PracticePart = Schemas["PartPublic"];
export type AnswerType = Schemas["AnswerType"];
export type FinalFormat = Schemas["FinalFormat"];
/** One stimulus of a question, tagged by its `kind`. */
export type Stimulus = PracticeQuestion["stimuli"][number];
export type TableStimulus = Schemas["TableStimulus"];
export type GraphStimulus = Schemas["GraphStimulus"];
export type GraphNode = Schemas["GraphNode"];
export type StringStimulus = Schemas["StringStimulus"];
export type MathStimulus = Schemas["MathStimulus"];
export type AttemptCreate = Schemas["AttemptCreate"];
/** One choice or final part's answer, tagged by its `answer_type`, sent when submitting. */
export type PartAnswer = NonNullable<AttemptCreate["answers"]>[number];
export type AttemptRubricUpdate = Schemas["AttemptRubricUpdate"];
/** One rubric part's ticks, sent after the result has shown its model solution. */
export type RubricAnswer = Schemas["RubricAnswer"];
/** Why the server could not grade one part's answer (the `detail` of a grading 422). */
export type GradingProblem = Schemas["GradingProblem"];
/** Why a job request was throttled (the `detail` of a 429 resource_exhausted response). */
export type RateLimitProblem = Schemas["RateLimitProblem"];
/**
 * A graded attempt as openapi-fetch returns it: its `Readable` mapping turns the edge tuples of
 * a final key into plain arrays, so the type is derived the same way.
 */
export type AttemptResult = Readable<Schemas["AttemptResult"]>;
export type PartResult = AttemptResult["part_results"][number];
/** A final part's key, revealed after grading, tagged by its `format`. */
export type FinalKey = NonNullable<PartResult["final_key"]>;
export type PracticeSummary = Schemas["PracticeSummary"];
export type PracticeLectureCount = Schemas["PracticeLectureCount"];
export type PartGrounding = Schemas["PartGrounding"];

export type CourseRadar = Schemas["CourseRadarPublic"];
export type CourseRadarHit = Schemas["CourseRadarHitPublic"];
export type RadarTopicHint = Schemas["RadarTopicHint"];

export type MockExamSummary = Schemas["MockExamSummary"];
export type MockExamPublic = Schemas["MockExamPublic"];
export type MockExamQuestion = Schemas["MockExamQuestionPublic"];
export type MockExamAttemptSummary = Schemas["MockExamAttemptSummary"];
/** An attempt as openapi-fetch returns it, so its part results match `PartResult`. */
export type MockExamAttemptDetail = Readable<Schemas["MockExamAttemptDetail"]>;
export type MockExamSubmitBody = Schemas["MockExamSubmitBody"];
export type MockExamRubricBody = Schemas["MockExamRubricBody"];
export type QuestionGradeResult = MockExamAttemptDetail["question_results"][number];
export type ExamWarning = Schemas["ExamWarning"];

export type AskJob = Schemas["AskLectureJobPublic"];
export type ExtractTemplateJob = Schemas["ExtractTemplateJobPublic"];
export type GenerateMockExamJob = Schemas["GenerateMockExamJobPublic"];
export type AnalyzeLectureJob = Schemas["AnalyzeLectureJobPublic"];
export type GeneratePracticeJob = Schemas["GeneratePracticeJobPublic"];
export type Job =
  | Schemas["GeneralAnswerJobPublic"]
  | AskJob
  | ExtractTemplateJob
  | GenerateMockExamJob
  | AnalyzeLectureJob
  | GeneratePracticeJob;
export type JobStatus = Schemas["JobStatus"];
export type JobKind = Schemas["JobKind"];
export type AskLectureCreate = Schemas["AskLectureCreate"];
export type AskLectureResult = Schemas["AskLectureResult"];
export type LectureCitation = Schemas["CitationPublic"];
export type SpeakerRole = Schemas["SpeakerRole"];
/** One stored job event's data, tagged by its `type`. */
export type JobEventData = Schemas["JobEventPublic"]["data"];
export type JobEventType = JobEventData["type"];

export type ServiceHealth = Schemas["ServiceHealth"];
export type JobsHealth = Schemas["JobsHealth"];

export type AIMode = Schemas["AIMode"];
export type AIModeStatus = Schemas["AIModeStatus"];
export type AIModeUpdate = Schemas["AIModeUpdate"];

export type CalendarItem = Schemas["CalendarItem"];
