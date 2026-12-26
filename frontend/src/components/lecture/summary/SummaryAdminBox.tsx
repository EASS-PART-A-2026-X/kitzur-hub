/**
 * The lecture's logistics (dates, submissions, what comes next) in one warm box above the topics.
 */
import { useTranslation } from "react-i18next";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Admin box; nothing when the lecture had no logistics.
 *
 * @param props The admin lines.
 * @returns The box, or null.
 */
export function SummaryAdminBox({ items }: { items: string[] }) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <SummaryPanel title={t("lectureAnalysis.admin")} className="kh-sum-admin">
      <ul className="kh-sum-bullets">
        {keyed(items, (item) => item).map(({ key, item }) => (
          <li key={key} dir={dirOf(item)}>
            <FormulaText>{item}</FormulaText>
          </li>
        ))}
      </ul>
    </SummaryPanel>
  );
}
