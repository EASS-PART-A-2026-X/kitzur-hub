/**
 * Every app-wide provider in one place: i18n, direction, theme, data, toasts.
 */
import { DirectionProvider, localStorageColorSchemeManager, MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { STORAGE_KEYS } from "../config/storage";
import i18n from "../i18n";
import { cssVariablesResolver, theme } from "./theme";

/** Keeps the chosen light or dark scheme on this device. */
const colorSchemeManager = localStorageColorSchemeManager({ key: STORAGE_KEYS.colorScheme });

interface ProvidersProps {
  queryClient: QueryClient;
  children: ReactNode;
  /** "test" turns off Mantine transitions and portals so tests see dialogs at once. */
  env?: "default" | "test";
}

/**
 * Wrap the app (or a test) with all providers.
 *
 * @param props The query client, the content to render, and the environment.
 * @returns The wrapped tree.
 */
export function Providers({ queryClient, children, env = "default" }: ProvidersProps) {
  return (
    <I18nextProvider i18n={i18n}>
      <DirectionProvider initialDirection={i18n.dir()}>
        <MantineProvider
          theme={theme}
          env={env}
          colorSchemeManager={colorSchemeManager}
          cssVariablesResolver={cssVariablesResolver}
          defaultColorScheme="light"
        >
          <Notifications position="top-center" />
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </MantineProvider>
      </DirectionProvider>
    </I18nextProvider>
  );
}
