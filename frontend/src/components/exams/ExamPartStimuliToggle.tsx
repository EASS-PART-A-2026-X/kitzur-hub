/**
 * Collapsible stimulus viewer shown at an exam part, so a graph or table stays reachable
 * without scrolling back to the top of the question.
 */
import { UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { STIMULUS_KIND } from "../../api/generated";
import type { Stimulus } from "../../api/types";
import { StimulusView } from "../practice/StimulusView";

interface ExamPartStimuliToggleProps {
  stimuli: readonly Stimulus[];
}

/**
 * Pick the localized toggle label matching the stimulus kind(s).
 *
 * @param stimuli The stimuli the toggle reveals.
 * @param opened Whether the stimuli are currently shown.
 * @returns The i18n key under `exams.mock.runner`.
 */
function toggleLabelKey(stimuli: readonly Stimulus[], opened: boolean) {
  const onlyGraphs = stimuli.every((item) => item.kind === STIMULUS_KIND.GRAPH);
  if (onlyGraphs) return opened ? "exams.mock.runner.hideGraph" : "exams.mock.runner.showGraph";
  const onlyTables = stimuli.every((item) => item.kind === STIMULUS_KIND.TABLE);
  if (onlyTables) return opened ? "exams.mock.runner.hideTable" : "exams.mock.runner.showTable";
  return opened ? "exams.mock.runner.hideStimulus" : "exams.mock.runner.showStimulus";
}

/**
 * Render a button that toggles an inline copy of the part's stimuli. Wide screens hide it where
 * the data already stands beside the part (exam-runner.css, exam-parts.css).
 *
 * @param props The relevant stimuli for the part.
 * @returns The toggle and collapsible stimuli, or nothing when there are no stimuli.
 */
export function ExamPartStimuliToggle({ stimuli }: ExamPartStimuliToggleProps) {
  const { t } = useTranslation();
  const [opened, toggle] = useDisclosure(false);
  const panelId = useId();

  if (stimuli.length === 0) return null;

  return (
    <div className="kh-part-stimulus-mobile">
      <UnstyledButton
        type="button"
        className="kh-text-action kh-part-stimulus-btn"
        aria-expanded={opened}
        aria-controls={panelId}
        onClick={toggle.toggle}
      >
        {t(toggleLabelKey(stimuli, opened))}
      </UnstyledButton>
      {opened && (
        <div id={panelId} className="kh-stimuli kh-part-stimulus-panel">
          {stimuli.map((stimulus) => (
            <StimulusView key={stimulus.id} stimulus={stimulus} />
          ))}
        </div>
      )}
    </div>
  );
}
