/**
 * Turns any thrown error into user-facing text in the active language.
 */
import type { TFunction } from "i18next";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, type FieldError } from "../api/errors";
import he from "../i18n/locales/he";
import { linkImportReason, rateLimitProblem } from "../lib/guards";

/** Seconds per minute for rounding a rate-limit retry wait to display text. */
const SECONDS_PER_MINUTE = 60;

/** Translated messages for one failed request. */
interface ErrorMessages {
  /** One sentence for an alert or toast. */
  summary: string;
  /** Per-field messages for forms, keyed by field name. */
  fields: Record<string, string>;
}

/**
 * Hook returning a function that describes errors in the current language.
 *
 * @returns `describeError(error)`, safe to call with anything a promise rejected with.
 */
export function useErrorMessage(): (error: unknown) => ErrorMessages {
  const { t } = useTranslation();

  return useCallback(
    (error: unknown): ErrorMessages => {
      if (!(error instanceof ApiError)) {
        return { summary: t("errors.server"), fields: {} };
      }
      const fields: Record<string, string> = {};
      for (const fieldError of error.fieldErrors) {
        fields[fieldError.field] ??= describeField(fieldError, t);
      }
      // A failed lecture link says why (no captions, blocked...), which says more than its status.
      const reason = linkImportReason(error.detail);
      const throttled = rateLimitProblem(error.detail);
      const summary = reason
        ? t(`errors.link.${reason}`)
        : throttled !== null
          ? t(`errors.throttle.${throttled.scope}`, {
              limit: throttled.limit,
              minutes: Math.max(1, Math.ceil(throttled.retry_after_seconds / SECONDS_PER_MINUTE)),
            })
          : t(`errors.${error.kind}`);
      return { summary, fields };
    },
    [t],
  );
}

/**
 * Translate one Pydantic error, falling back to a generic message for unknown types.
 *
 * @param fieldError Parsed 422 entry.
 * @param t Translation function.
 * @returns The field message.
 */
function describeField(fieldError: FieldError, t: TFunction<"translation", undefined>): string {
  // Pydantic adds error types over time; one without a message falls back to a generic one.
  return isValidationType(fieldError.type)
    ? t(`validation.${fieldError.type}`, fieldError.ctx)
    : t("validation.fallback");
}

/**
 * Check that a Pydantic error type has a message in the locale.
 *
 * @param type Pydantic's error type, such as "string_too_long".
 * @returns True when `validation.<type>` is a translation key.
 */
function isValidationType(type: string): type is keyof typeof he.validation {
  return Object.hasOwn(he.validation, type);
}
