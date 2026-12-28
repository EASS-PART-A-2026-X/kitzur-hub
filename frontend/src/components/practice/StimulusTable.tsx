/**
 * A table stimulus: short cells in a bordered grid with tabular figures.
 */
import type { TableStimulus } from "../../api/types";
import { byPosition } from "../../lib/keys";
import { dirOf } from "../../lib/text";

/**
 * Render the header row and the body rows; cells keep their own text direction.
 *
 * @param props The table stimulus.
 * @returns The table.
 */
export function StimulusTable({ stimulus }: { stimulus: TableStimulus }) {
  return (
    <div className="kh-stimulus-scroll">
      <table className="kh-stimulus-table kh-figures">
        {stimulus.caption && (
          <caption>
            <bdi dir={dirOf(stimulus.caption)}>{stimulus.caption}</bdi>
          </caption>
        )}
        <thead>
          <tr>
            {byPosition(stimulus.headers).map(({ key, value }) => (
              <th key={key} dir={dirOf(value)} scope="col">
                {value}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {byPosition(stimulus.rows).map((row) => (
            <tr key={row.key}>
              {byPosition(row.value).map(({ key, value }) => (
                <td key={key} dir={dirOf(value)}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
