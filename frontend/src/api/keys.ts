/**
 * Query keys for TanStack Query, built in one place so reads and the
 * invalidations after writes always agree.
 */
export const queryKeys = {
  health: ["health"] as const,
  aiMode: ["ai-mode"] as const,
  courses: {
    all: ["courses"] as const,
    list: () => [...queryKeys.courses.all, "list"] as const,
    detail: (courseId: number) => [...queryKeys.courses.all, "detail", courseId] as const,
    radar: (courseId: number) => [...queryKeys.courses.all, courseId, "radar"] as const,
    /** Under the course keys, so every course and task write refetches the calendar too. */
    calendar: (courseId: number | null) =>
      [...queryKeys.courses.all, "calendar", courseId ?? "all"] as const,
  },
  examTemplate: (courseId: number) =>
    [...queryKeys.courses.all, courseId, "exam-template"] as const,
  jobs: {
    all: ["jobs"] as const,
    ask: (courseId: number) => [...queryKeys.jobs.all, "ask", courseId] as const,
    /** Under the course's ask key, so asking from anywhere refetches every open history. */
    askHistory: (courseId: number, lectureId?: number) =>
      [...queryKeys.jobs.ask(courseId), lectureId ?? "all"] as const,
    extractTemplate: (courseId: number) =>
      [...queryKeys.jobs.all, "extract-template", courseId] as const,
    generateMockExam: (courseId: number) =>
      [...queryKeys.jobs.all, "generate-mock-exam", courseId] as const,
    analyzeLectures: () => [...queryKeys.jobs.all, "analyze-lecture"] as const,
    analyzeCourseLectures: (courseId: number) =>
      [...queryKeys.jobs.analyzeLectures(), courseId] as const,
    analyzeLecture: (courseId: number, lectureId: number) =>
      [...queryKeys.jobs.analyzeCourseLectures(courseId), lectureId] as const,
    generatePractice: (courseId: number) =>
      [...queryKeys.jobs.all, "generate-practice", courseId] as const,
  },
  mockExams: {
    all: ["mock-exams"] as const,
    byCourse: (courseId: number) => [...queryKeys.mockExams.all, "course", courseId] as const,
    detail: (examId: number) => [...queryKeys.mockExams.all, "detail", examId] as const,
    attempts: (examId: number) => [...queryKeys.mockExams.all, "attempts", examId] as const,
    attempt: (attemptId: number) => [...queryKeys.mockExams.all, "attempt", attemptId] as const,
  },
  lectures: {
    all: ["lectures"] as const,
    byCourse: (courseId: number) => [...queryKeys.lectures.all, "course", courseId] as const,
    detail: (lectureId: number) => [...queryKeys.lectures.all, "detail", lectureId] as const,
    analysis: (lectureId: number) => [...queryKeys.lectures.all, "analysis", lectureId] as const,
  },
  materials: {
    all: ["materials"] as const,
    byCourse: (courseId: number) => [...queryKeys.materials.all, "course", courseId] as const,
    detail: (materialId: number) => [...queryKeys.materials.all, "detail", materialId] as const,
  },
  practice: {
    all: ["practice"] as const,
    summary: (courseId: number) => [...queryKeys.practice.all, "summary", courseId] as const,
    lectureSummary: (courseId: number, lectureId: number) =>
      [...queryKeys.practice.summary(courseId), lectureId] as const,
    counts: (courseId: number) => [...queryKeys.practice.all, "counts", courseId] as const,
    session: (courseId: number, options: object, round: number) =>
      [...queryKeys.practice.all, "session", courseId, options, round] as const,
  },
  tasks: {
    all: ["tasks"] as const,
    byCourse: (courseId: number) => [...queryKeys.tasks.all, courseId] as const,
    list: (courseId: number, status: string | null) =>
      [...queryKeys.tasks.byCourse(courseId), status ?? "all"] as const,
  },
  zoomHandoff: {
    all: ["zoomHandoff"] as const,
    fragment: (fragment: string) => [...queryKeys.zoomHandoff.all, fragment] as const,
  },
} as const;

/**
 * Every key that may hold data of one course, for dropping it when the course is deleted.
 * Records inside a course are cached by their own id, so their whole groups are named.
 *
 * @param courseId The deleted course.
 * @returns The keys, without the course list.
 */
export function courseDataKeys(courseId: number): ReadonlyArray<readonly unknown[]> {
  return [
    queryKeys.courses.detail(courseId),
    queryKeys.courses.radar(courseId),
    queryKeys.courses.calendar(courseId),
    queryKeys.examTemplate(courseId),
    queryKeys.tasks.byCourse(courseId),
    queryKeys.jobs.all,
    queryKeys.lectures.all,
    queryKeys.materials.all,
    queryKeys.mockExams.all,
    queryKeys.practice.all,
  ];
}
