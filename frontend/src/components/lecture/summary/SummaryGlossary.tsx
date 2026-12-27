/**
 * The terms of a lecture, each with a one-line definition.
 */
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { GlossaryTerm } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Glossary as a two-column table; nothing when the lecture has no terms.
 *
 * @param props The terms, and the ref the topic map follows.
 * @returns The glossary, or null.
 */
export function SummaryGlossary({ terms, ref }: { terms: GlossaryTerm[]; ref?: Ref<HTMLElement> }) {
  const { t } = useTranslation();
  if (terms.length === 0) return null;
  return (
    <SummaryPanel ref={ref} title={t("lectureAnalysis.glossary")}>
      <table className="kh-sum-table">
        <thead>
          <tr>
            <th scope="col">{t("lectureAnalysis.term")}</th>
            <th scope="col">{t("lectureAnalysis.definition")}</th>
          </tr>
        </thead>
        <tbody>
          {keyed(terms, ({ term }) => term).map(({ key, item: term }) => (
            <tr key={key}>
              {/* The direction sits inside the cell, so an English term still starts on the right. */}
              <th scope="row" className="kh-sum-term">
                <bdi dir={dirOf(term.term)}>{term.term}</bdi>
              </th>
              <td dir={dirOf(term.definition)}>
                <FormulaText>{term.definition}</FormulaText>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SummaryPanel>
  );
}
