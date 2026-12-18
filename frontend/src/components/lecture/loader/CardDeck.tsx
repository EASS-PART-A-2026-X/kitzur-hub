/**
 * The cards lane's icon: three stacked cards; the top one deals while cards are written.
 */
import type { LoaderStatus } from "../../../config/constants";

/**
 * Card deck icon.
 *
 * @param props The lane status.
 * @returns The icon.
 */
export function CardDeck({ status }: { status: LoaderStatus }) {
  return (
    <div className="kh-deck" data-status={status} aria-hidden>
      <span className="kh-deck-card" />
      <span className="kh-deck-card" />
      <span className="kh-deck-card" />
    </div>
  );
}
