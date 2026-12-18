/**
 * Type-checks every t("...") key against the Hebrew locale at compile time.
 *
 * Developer note: `Locale` keeps the exact key tree while widening leaf values to `string`, so
 * TypeScript does not parse `{{...}}` placeholders across hundreds of literal values and hit
 * TS2589 as the locale grows.
 */
import "i18next";
import type { Locale } from "./locales/he";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: Locale };
  }
}
