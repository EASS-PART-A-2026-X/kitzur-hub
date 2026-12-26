/**
 * Top-level page frame shared with Home: the home side column beside the content panel.
 */
import type { ReactNode } from "react";
import { Outlet } from "react-router";
import { useCourses } from "../hooks/useCourses";
import { ContentPanel } from "./ContentPanel";
import { HomeSidebar } from "./HomeSidebar";

/**
 * Render the HomeSidebar and ContentPanel around either explicit children or nested routes.
 *
 * @param props Optional direct children; renders `<Outlet />` when omitted.
 * @returns The framed page.
 */
export function HomeFrame({ children }: { children?: ReactNode }) {
  const courses = useCourses();
  return (
    <>
      <HomeSidebar courses={courses.data ?? []} />
      <ContentPanel>{children ?? <Outlet />}</ContentPanel>
    </>
  );
}
