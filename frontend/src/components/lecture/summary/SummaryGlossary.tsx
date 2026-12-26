/**
 * The terms of a lecture, each with a one-line definition.
 */
import { useTranslation } from "react-i18next";
import type { GlossaryTerm } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Glossary as a two-column table; nothing when the lecture has no terms.
 *
 * @param props The terms.
 * @returns The glossary, or null.
 */
export function SummaryGlossary({ terms }: { terms: GlossaryTerm[] }) {
  const { t } = useTranslation();
  if (terms.length === 0) return null;
  return (
    <SummaryPanel title={t("lectureAnalysis.glossary")}>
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
              <th scope="row" className="kh-sum-term" dir={dirOf(term.term)}>
                {term.term}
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
