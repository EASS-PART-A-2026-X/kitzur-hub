/**
 * Words quoted from a lecture, with who said them.
 */
import { useTranslation } from "react-i18next";
import { SPEAKER_ROLE } from "../api/generated";
import type { SpeakerRole } from "../api/types";
import { DEFAULT_SPEAKER } from "../config/constants";
import { dirOf } from "../lib/text";

interface SpeakerQuoteProps {
  speaker: SpeakerRole;
  children: string;
  /** Extra class for the place it is shown in. */
  className?: string;
}

/**
 * The speaker's name above the quote; a voice the transcript does not name gets no label. Only
 * the lecturer's words are set in the quote serif.
 *
 * @param props The speaker, the quoted words and an extra class.
 * @returns The quote.
 */
export function SpeakerQuote({ speaker, children, className }: SpeakerQuoteProps) {
  const { t } = useTranslation();
  const voice = speaker === DEFAULT_SPEAKER ? "kh-quote" : "kh-quote kh-quote-other";
  return (
    <div className={className ? `${voice} ${className}` : voice}>
      {speaker !== SPEAKER_ROLE.UNKNOWN && (
        <span className="kh-speaker">{t(`lectures.speakers.${speaker}`)}</span>
      )}
      <p className="kh-quote-text" dir={dirOf(children)}>
        {children}
      </p>
    </div>
  );
}
