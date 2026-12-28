/**
 * Browser entry point.
 */
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@mantine/dropzone/styles.css";
import "@fontsource/ibm-plex-sans-hebrew/hebrew-400.css";
import "@fontsource/ibm-plex-sans-hebrew/hebrew-500.css";
import "@fontsource/ibm-plex-sans-hebrew/hebrew-600.css";
import "@fontsource/ibm-plex-sans-hebrew/hebrew-700.css";
import "@fontsource/ibm-plex-sans-hebrew/latin-400.css";
import "@fontsource/ibm-plex-sans-hebrew/latin-500.css";
import "@fontsource/ibm-plex-sans-hebrew/latin-600.css";
import "@fontsource/ibm-plex-sans-hebrew/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/frank-ruhl-libre/hebrew-400.css";
import "@fontsource/frank-ruhl-libre/latin-400.css";
import "katex/dist/katex.min.css";
import "./app/figures.css";
import "./app/tokens.css";
import "./app/course-tones.css";
import "./app/course-identity.css";
import "./app/frame.css";
import "./app/breadcrumb.css";
import "./app/sidebar-rail.css";
import "./app/theme-shell.css";
import "./app/feedback.css";
import "./app/motion.css";
import "./app/desk.css";
import "./app/passing-thread.css";
import "./app/desk-tools.css";
import "./app/calendar.css";
import "./app/home.css";
import "./app/home-focus.css";
import "./app/home-start.css";
import "./app/screens.css";
import "./app/quotes.css";
import "./app/practice.css";
import "./app/practice-session.css";
import "./app/practice-flashcard.css";
import "./app/practice-builder.css";
import "./app/practice-hub.css";
import "./app/practice-setup.css";
import "./app/materials-form.css";
import "./app/tasks.css";
import "./app/forms.css";
import "./app/exams.css";
import "./app/mock-exams.css";
import "./app/exam-runner.css";
import "./app/exam-parts.css";
import "./app/exam-results.css";
import "./app/lecture-analysis.css";
import "./app/lecture-summary.css";
import "./app/lecture-summary-blocks.css";
import "./app/topic-map.css";
import "./app/lecture-loader.css";
import "./app/lecture-loader-art.css";
import "./app/lecture-loader-radar.css";
import "./app/brand-loader.css";
import "./app/liquid-vessel.css";
import "./app/course-radar.css";
import "./app/exam-hints.css";
import "./app/status.css";
import "./app/import.css";
import "./app/lectures.css";
import "./app/lecture-page.css";
import "./app/ask-cta.css";
import "./app/lecture-timeline.css";
import "./app/ask.css";
import "./app/ask-loader.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Providers } from "./app/Providers";
import { createQueryClient } from "./app/queryClient";
import { routes } from "./app/routes";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <Providers queryClient={createQueryClient()}>
      <RouterProvider router={createBrowserRouter(routes)} />
    </Providers>
  </StrictMode>,
);
