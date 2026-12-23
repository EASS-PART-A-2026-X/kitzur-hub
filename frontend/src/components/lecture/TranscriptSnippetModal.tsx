/**
 * A popup with the transcript words behind a summary topic, task or radar hit.
 */
import { Button, Group, Modal } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { Segment } from "../../api/types";
import { formatClock } from "../../lib/format";
import { dirOf } from "../../lib/text";
import { extractTranscriptSnippet } from "../../lib/transcriptSnippet";
import { SpeakerQuote } from "../SpeakerQuote";

/** What the popup shows: a transcript block and, optionally, the words to highlight in it. */
export interface QuotePreviewTarget {
  segmentIndex: number;
  quote?: string | null;
}

interface TranscriptSnippetModalProps {
  opened: boolean;
  /** The lecture's transcript blocks. */
  segments: readonly Segment[];
  /** The block to show, or null when nothing was picked. */
  target: QuotePreviewTarget | null;
  onClose: () => void;
  /** Open the full transcript at a block. */
  onOpenTranscript: (segmentIndex: number) => void;
}

/**
 * The highlighted sentence with a little muted context around it, and a quiet way on to the
 * full transcript.
 *
 * @param props Whether it is open, the transcript, the target and the handlers.
 * @returns The modal.
 */
export function TranscriptSnippetModal({
  opened,
  segments,
  target,
  onClose,
  onOpenTranscript,
}: TranscriptSnippetModalProps) {
  const { t } = useTranslation();
  const snippet = target
    ? extractTranscriptSnippet(segments, target.segmentIndex, target.quote)
    : null;
  return (
    <Modal
      opened={opened && snippet !== null}
      onClose={onClose}
      title={t("lectureAnalysis.quoteModal.title")}
      centered
    >
      {snippet && (
        <div className="kh-snippet">
          <span className="kh-ts kh-snippet-time" dir="ltr">
            {formatClock(snippet.startSec)}
          </span>
          {snippet.before && (
            <p className="kh-snippet-context" dir={dirOf(snippet.before)}>
              {snippet.before}
            </p>
          )}
          <SpeakerQuote speaker={snippet.speaker} className="kh-snippet-focus">
            {snippet.focus}
          </SpeakerQuote>
          {snippet.after && (
            <p className="kh-snippet-context" dir={dirOf(snippet.after)}>
              {snippet.after}
            </p>
          )}
          <Group justify="flex-end">
            <Button
              variant="subtle"
              size="xs"
              onClick={() => {
                onOpenTranscript(snippet.segmentIndex);
                onClose();
              }}
            >
              {t("lectureAnalysis.quoteModal.openTranscript")}
            </Button>
          </Group>
        </div>
      )}
    </Modal>
  );
}
