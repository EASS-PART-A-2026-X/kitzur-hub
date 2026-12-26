/**
 * Load the counts of everything inside a course before confirming permanent deletion.
 */
import { useQuery } from "@tanstack/react-query";
import {
  lecturesQuery,
  materialsQuery,
  mockExamsQuery,
  practiceSummaryQuery,
  tasksQuery,
} from "../api/queries";

/** Real counts per course resource, or undefined when not yet known or unavailable. */
export interface CourseDeleteCounts {
  lectures: number | undefined;
  materials: number | undefined;
  tasks: number | undefined;
  questions: number | undefined;
  mockExams: number | undefined;
}

/**
 * Query each course resource through the app's shared query definitions, only while the
 * delete dialog is open. Already-cached queries (lectures, tasks, mock exams on the Desk) resolve
 * immediately without waiting on the network.
 *
 * @param courseId Course about to be deleted.
 * @param enabled Fetch only while the delete dialog is open.
 * @returns Real counts where available, or undefined for kinds whose count is unavailable.
 */
export function useCourseDeleteSummary(courseId: number, enabled: boolean): CourseDeleteCounts {
  const lectures = useQuery({ ...lecturesQuery(courseId), enabled });
  const materials = useQuery({ ...materialsQuery(courseId), enabled });
  const tasks = useQuery({ ...tasksQuery(courseId, null), enabled });
  const practice = useQuery({ ...practiceSummaryQuery(courseId), enabled });
  const mockExams = useQuery({ ...mockExamsQuery(courseId), enabled });

  return {
    lectures: lectures.data?.length,
    materials: materials.data?.length,
    tasks: tasks.data?.length,
    questions: practice.data?.questions,
    mockExams: mockExams.data?.length,
  };
}
