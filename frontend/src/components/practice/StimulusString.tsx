/**
 * A string stimulus as a ribbon of monospaced cells, with each index above its character
 * (the layout KMP and edit-distance questions refer to).
 */
import { useTranslation } from "react-i18next";
import type { StringStimulus } from "../../api/types";
import { byPosition } from "../../lib/keys";

/**
 * Render the string left to right, one cell per character, indexed from 0 when `indexed`.
 *
 * @param props The string stimulus.
 * @returns The ribbon.
 */
export function StimulusString({ stimulus }: { stimulus: StringStimulus }) {
  const { t } = useTranslation();
  const indexed = stimulus.indexed ?? true;
  return (
    <div className="kh-string" dir="ltr">
      {stimulus.label && (
        <span className="kh-string-label">
          {t("practice.stringLabel", { label: stimulus.label })}
        </span>
      )}
      <ol className="kh-string-cells">
        {byPosition([...stimulus.value]).map(({ key, value }) => (
          <li key={key} className="kh-string-cell">
            {indexed && <span className="kh-string-index">{key}</span>}
            <span className="kh-string-char">{value}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
