/**
 * The lecturer's side remarks (tips, warnings, exam hints), grouped by subject.
 */
import { useTranslation } from "react-i18next";
import type { LecturerNoteGroup } from "../../../api/types";
import { dirOf } from "../../../lib/text";
import { SummaryPanel } from "./SummaryPanel";

/**
 * Lecturer notes block; nothing when there are none.
 *
 * @param props The note groups.
 * @returns The block, or null.
 */
export function SummaryLecturerNotes({ groups }: { groups: LecturerNoteGroup[] }) {
  const { t } = useTranslation();
  if (groups.length === 0) return null;
  return (
    <SummaryPanel title={t("lectureAnalysis.lecturerNotes")}>
      {groups.map((group) => (
        <div key={group.heading} className="kh-sum-note-group">
          <h4 className="kh-sum-note-heading" dir={dirOf(group.heading)}>
            {group.heading}
          </h4>
          <ul className="kh-sum-bullets">
            {group.items.map((item) => (
              <li key={item} dir={dirOf(item)}>
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </SummaryPanel>
  );
}
