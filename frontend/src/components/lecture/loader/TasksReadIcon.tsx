/**
 * The tasks lane's icon: a page of text with a reading band moving down it while tasks are
 * looked for. When the lane is done, found tasks show as green lines.
 */
import { LOADER_STATUS, type LoaderStatus } from "../../../config/constants";

/** Page lines as CSS width classes; the marked ones turn green when tasks were found. */
const LINES = [
  { width: "kh-readpage-line-90", hit: false },
  { width: "kh-readpage-line-70", hit: false },
  { width: "kh-readpage-line-85", hit: true },
  { width: "kh-readpage-line-60", hit: false },
  { width: "kh-readpage-line-80", hit: true },
  { width: "kh-readpage-line-50", hit: false },
] as const;

/**
 * Page icon of the tasks lane.
 *
 * @param props The lane status and whether any task was found.
 * @returns The icon.
 */
export function TasksReadIcon({ status, found }: { status: LoaderStatus; found: boolean }) {
  const done = status === LOADER_STATUS.DONE;
  return (
    <div className="kh-readpage" data-status={status} aria-hidden>
      {LINES.map((line) => (
        <i
          key={line.width}
          className={`kh-readpage-line ${line.width}`}
          data-hit={done && found && line.hit}
        />
      ))}
      {status === LOADER_STATUS.ACTIVE && <span className="kh-readpage-read" />}
    </div>
  );
}
