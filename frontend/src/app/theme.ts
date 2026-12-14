/**
 * Mantine theme: the Night Studio system (dark only, one yellow accent, 4px corners, no shadows).
 * Colours mirror `tokens.css`.
 */
import { createTheme, type MantineColorsTuple } from "@mantine/core";

/** Yellow accent; shade 6 is the token `--kh-accent`. */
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

// Mantine reads the radius from the design tokens, so tokens.css stays the one place for sizes.
const radius = "var(--kh-radius)";
const noShadow = { defaultProps: { shadow: undefined } };

export const theme = createTheme({
  colors: { accent, dark },
  primaryColor: "accent",
  primaryShade: 6,
  autoContrast: true,
  black: "#131416",
  white: "#ECE8E1",
  fontFamily: "var(--kh-font-ui)",
  fontFamilyMonospace: "var(--kh-font-mono)",
  headings: { fontFamily: "var(--kh-font-ui)" },
  radius: { xs: radius, sm: radius, md: radius, lg: radius, xl: radius },
  defaultRadius: "xs",
  shadows: { xs: "none", sm: "none", md: "none", lg: "none", xl: "none" },
  components: {
    Paper: noShadow,
    Card: noShadow,
    Modal: noShadow,
    Menu: noShadow,
    Popover: noShadow,
  },
});
