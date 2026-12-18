/**
 * The terms of a lecture, each with a one-line definition.
 */
import { useTranslation } from "react-i18next";
import type { GlossaryTerm } from "../../../api/types";
import { dirOf } from "../../../lib/text";

/**
 * Glossary list; nothing when the lecture has no terms.
 *
 * @param props The terms.
 * @returns The glossary, or null.
 */
export function SummaryGlossary({ terms }: { terms: GlossaryTerm[] }) {
  const { t } = useTranslation();
  if (terms.length === 0) return null;
  return (
    <section className="kh-sum-glossary" aria-label={t("lectureAnalysis.glossary")}>
      <h3 className="kh-sum-glossary-title">{t("lectureAnalysis.glossary")}</h3>
      <dl>
        {terms.map((term) => (
          <div key={term.term} className="kh-sum-term">
            <dt dir={dirOf(term.term)}>{term.term}</dt>
            <dd dir={dirOf(term.definition)}>{term.definition}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
