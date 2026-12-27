/**
 * Route table. Patterns come from config/constants so links and routes stay in sync.
 */
import type { ReactElement } from "react";
import type { RouteObject } from "react-router";
import { ContentPanel } from "../components/ContentPanel";
import { HomeFrame } from "../components/HomeFrame";
import { COURSE_SECTIONS, type CourseSection, ROUTE_PATTERNS, ROUTES } from "../config/constants";
import { EXAM_ROUTE_PATTERNS } from "../config/exams";
import { COURSE_ZOOM_IMPORT } from "../config/zoomHandoff";
import { AskPage } from "../pages/AskPage";
import { CourseLayout } from "../pages/CourseLayout";
import { DeskPage } from "../pages/DeskPage";
import { ExamsPage } from "../pages/ExamsPage";
import { HomePage } from "../pages/HomePage";
import { LecturePage } from "../pages/LecturePage";
import { LecturesPage } from "../pages/LecturesPage";
import { MaterialsPage } from "../pages/MaterialsPage";
import { MockExamAttemptPage } from "../pages/MockExamAttemptPage";
import { MockExamCoverPage } from "../pages/MockExamCoverPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { PracticePage } from "../pages/PracticePage";
import { StatusPage } from "../pages/StatusPage";
import { TasksPage } from "../pages/TasksPage";
import { ZoomImportPage } from "../pages/ZoomImportPage";
import { Layout } from "./Layout";
import { RouteError } from "./RouteError";

/** The page for each course section. */
const SECTION_PAGES: Record<CourseSection, ReactElement> = {
  ask: <AskPage />,
  tasks: <TasksPage />,
  materials: <MaterialsPage />,
  practice: <PracticePage />,
  exams: <ExamsPage />,
};

/**
 * Catch a crash of any of these pages in place, so the side column around it keeps working.
 *
 * @param pages Routes of one frame.
 * @returns The frame's children.
 */
function guarded(pages: RouteObject[]): RouteObject[] {
  return [{ errorElement: <RouteError />, children: pages }];
}

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    errorElement: (
      <Layout>
        <ContentPanel>
          <RouteError />
        </ContentPanel>
      </Layout>
    ),
    children: [
      { path: ROUTE_PATTERNS.home, element: <HomePage /> },
      {
        element: <HomeFrame />,
        children: guarded([
          { path: ROUTES.zoomImport, element: <ZoomImportPage /> },
          { path: ROUTE_PATTERNS.status, element: <StatusPage /> },
        ]),
      },
      {
        path: ROUTE_PATTERNS.course,
        element: <CourseLayout />,
        children: guarded([
          { index: true, element: <DeskPage /> },
          ...COURSE_SECTIONS.map((section) => ({
            path: section,
            element: SECTION_PAGES[section],
          })),
          { path: ROUTE_PATTERNS.lectures, element: <LecturesPage /> },
          { path: ROUTE_PATTERNS.lecture, element: <LecturePage /> },
          { path: EXAM_ROUTE_PATTERNS.mockExamCover, element: <MockExamCoverPage /> },
          { path: ROUTE_PATTERNS.mockExamAttempt, element: <MockExamAttemptPage /> },
          { path: COURSE_ZOOM_IMPORT.PATTERN, element: <ZoomImportPage /> },
          { path: "*", element: <NotFoundPage /> },
        ]),
      },
      {
        path: "*",
        element: (
          <HomeFrame>
            <NotFoundPage />
          </HomeFrame>
        ),
      },
    ],
  },
];
