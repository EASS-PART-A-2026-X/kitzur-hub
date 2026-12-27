/**
 * The lecturer's side remarks (tips, warnings, exam hints), grouped by subject.
 */
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import type { LecturerNoteGroup } from "../../../api/types";
import { keyed } from "../../../lib/listKeys";
import { dirOf } from "../../../lib/text";
import { FormulaText } from "../../FormulaText";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Lecturer notes block; nothing when there are none.
 *
 * @param props The note groups, and the ref the topic map follows.
 * @returns The block, or null.
 */
export function SummaryLecturerNotes({
  groups,
  ref,
}: {
  groups: LecturerNoteGroup[];
  ref?: Ref<HTMLElement>;
}) {
  const { t } = useTranslation();
  if (groups.length === 0) return null;
  return (
    <SummaryPanel ref={ref} title={t("lectureAnalysis.lecturerNotes")}>
      {keyed(groups, ({ heading }) => heading).map(({ key: groupKey, item: group }) => (
        <div key={groupKey} className="kh-sum-note-group">
          <h4 className="kh-sum-note-heading" dir={dirOf(group.heading)}>
            <FormulaText>{group.heading}</FormulaText>
          </h4>
          <ul className="kh-sum-bullets">
            {keyed(group.items, (item) => item).map(({ key, item }) => (
              <li key={key} dir={dirOf(item)}>
                <FormulaText>{item}</FormulaText>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </SummaryPanel>
  );
}
