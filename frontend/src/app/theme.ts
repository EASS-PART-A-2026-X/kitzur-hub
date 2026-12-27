/**
 * Mantine theme: the Night Studio system (light and dark, one yellow accent, 4px corners, no
 * shadows). Colours mirror `tokens.css`.
 */
import { type CSSVariablesResolver, createTheme, type MantineColorsTuple } from "@mantine/core";
import {
  DRAWER_TRANSITION,
  MENU_TRANSITION,
  MODAL_TRANSITION,
  TOOLTIP_TRANSITION,
} from "../config/menu";

/** Yellow accent; shade 6 is the dark scheme's `--kh-accent` and the filled-button colour in both. */
const accent: MantineColorsTuple = [
  "#FEFBE6",
  "#FCF5C4",
  "#F9EE9C",
  "#F7E877",
  "#F5E260",
  "#F3DD55",
  "#F2D94E",
  "#D9C043",
  "#BFA837",
  "#A68F2B",
];

// Mantine's dark scheme reads fixed shades: 0 text, 2 dimmed, 3 placeholder, 4 borders,
// 5 hover, 6 inputs and default buttons, 7 page body. They are mapped onto the tokens here.
const dark: MantineColorsTuple = [
  "#ECE8E1",
  "#C8C4BD",
  "#A3A09A",
  "#8A8781",
  "#3A3B40",
  "#2A2B2F",
  "#1B1C1F",
  "#131416",
  "#0E0F10",
  "#08090A",
];

// Mantine's light scheme reads gray: 0-1 light fills, 2-4 borders, 6-7 dimmed text. Mapped onto
// the light tokens the same way as dark above.
const gray: MantineColorsTuple = [
  "#F9F8F5",
  "#F4F2ED",
  "#EBE7DF",
  "#D9D4CA",
  "#C4BEB2",
  "#A39E94",
  "#7D7970",
  "#625F59",
  "#45433F",
  "#2A2928",
];

// Mantine reads the radius from the design tokens, so tokens.css stays the one place for sizes.
const radius = "var(--kh-radius)";
const noShadow = { defaultProps: { shadow: undefined } };

export const theme = createTheme({
  respectReducedMotion: true,
  colors: { accent, dark, gray },
  primaryColor: "accent",
  primaryShade: 6,
  autoContrast: true,
  black: "#131416",
  white: "#ECE8E1",
  fontFamily: "var(--kh-font-ui)",
  fontFamilyMonospace: "var(--kh-font-mono)",
  headings: {
    fontFamily: "var(--kh-font-ui)",
    sizes: {
      h1: { fontSize: "var(--kh-font-28)", lineHeight: "1.2" },
      h2: { fontSize: "var(--kh-font-28)", lineHeight: "1.25" },
      h3: { fontSize: "var(--kh-font-20)", lineHeight: "1.35" },
      h4: { fontSize: "var(--kh-font-16)", lineHeight: "1.45" },
      h5: { fontSize: "var(--kh-font-16)", lineHeight: "1.5" },
      h6: { fontSize: "var(--kh-font-14)", lineHeight: "1.5" },
    },
  },
  radius: { xs: radius, sm: radius, md: radius, lg: radius, xl: radius },
  defaultRadius: "xs",
  fontSizes: {
    xs: "var(--kh-font-14)",
    sm: "var(--kh-font-14)",
    md: "var(--kh-font-16)",
    lg: "var(--kh-font-20)",
    xl: "var(--kh-font-28)",
  },
  shadows: { xs: "none", sm: "none", md: "none", lg: "none", xl: "none" },
  components: {
    // Clamping would silently change what was typed; each form reports a number out of range.
    NumberInput: { defaultProps: { clampBehavior: "none" } },
    Paper: noShadow,
    Card: noShadow,
    Modal: { defaultProps: { shadow: undefined, transitionProps: MODAL_TRANSITION } },
    Drawer: { defaultProps: { shadow: undefined, transitionProps: DRAWER_TRANSITION } },
    Menu: { defaultProps: { shadow: undefined, transitionProps: MENU_TRANSITION } },
    Popover: { defaultProps: { shadow: undefined, transitionProps: MENU_TRANSITION } },
    Tooltip: { defaultProps: { transitionProps: TOOLTIP_TRANSITION } },
  },
});

/** Light-scheme `--kh-surface`, `--kh-accent`, and shared `--kh-error` reference (tokens.css). */
const LIGHT_SURFACE = "#FFFFFF";
const LIGHT_ACCENT_TEXT = "#7A6000";
const ERROR_TOKEN = "var(--kh-error)";
const MUTED_TOKEN = "var(--kh-muted)";

/** Error and red text variables mapped to `--kh-error` in both schemes. */
const ERROR_VARS = {
  "--mantine-color-error": ERROR_TOKEN,
  "--mantine-color-red-text": ERROR_TOKEN,
  "--mantine-color-red-6": ERROR_TOKEN,
  "--mantine-color-red-light-color": ERROR_TOKEN,
  "--mantine-color-red-outline": ERROR_TOKEN,
};

/**
 * Scheme-specific Mantine variables. Mantine paints bodies, default buttons, inputs, links and
 * accent text from `theme.white` and accent shade 6; both are tuned for the dark scheme (a beige
 * surface, yellow text on white), so the light scheme overrides them. Its dimmed and placeholder
 * grays are too pale to read, so they become `--kh-muted`. Error and red text colours
 * point at `--kh-error` in both schemes for >= 4.5:1 contrast.
 *
 * @returns Variables to merge over Mantine's defaults.
 */
export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    "--mantine-color-white": LIGHT_SURFACE,
    "--mantine-color-body": LIGHT_SURFACE,
    "--mantine-color-default": LIGHT_SURFACE,
    "--mantine-color-dimmed": MUTED_TOKEN,
    "--mantine-color-placeholder": MUTED_TOKEN,
    "--mantine-color-anchor": LIGHT_ACCENT_TEXT,
    "--mantine-color-accent-text": LIGHT_ACCENT_TEXT,
    "--mantine-color-accent-light-color": LIGHT_ACCENT_TEXT,
    "--mantine-color-accent-outline": LIGHT_ACCENT_TEXT,
    ...ERROR_VARS,
  },
  dark: {
    ...ERROR_VARS,
  },
});
