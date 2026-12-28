/**
 * The topic map on narrow screens: a small sticky button that opens the same list from the
 * bottom, beside a button to ask a question and the page scroll buttons.
 */
import { Button, Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconMessageQuestion } from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../../../config/constants";
import { LectureScrollButtons } from "../LectureScrollButtons";
import { SummaryTopicMap } from "./SummaryTopicMap";

/**
 * Sticky map button with its drawer, and the ask button; choosing an entry closes the drawer and
 * scrolls to it. A summary without topics has only the ask and scroll buttons.
 *
 * @param props The same entries, current index and handlers as the topic map itself.
 * @returns The bar, which the stylesheet hides where the map has its own column.
 */
export function SummaryTopicMapBar({
  onSelect,
  onAsk,
  ...map
}: ComponentProps<typeof SummaryTopicMap>) {
  const { t } = useTranslation();
  const [opened, drawer] = useDisclosure(false);
  return (
    <div className="kh-topic-map-bar">
      {map.sections.length > 0 && (
        <Button variant="default" aria-haspopup="dialog" onClick={drawer.open}>
          {t("lectureAnalysis.topicMap")}
        </Button>
      )}
      <button type="button" className="kh-ask-cta" onClick={onAsk}>
        <IconMessageQuestion size={ICON_SIZE.NAV} aria-hidden />
        <span>{t("lectureAnalysis.tabs.ask")}</span>
      </button>
      <LectureScrollButtons />
      <Drawer
        opened={opened}
        onClose={drawer.close}
        position="bottom"
        size="auto"
        title={t("lectureAnalysis.topicMap")}
        classNames={{ content: "kh-topic-map-sheet", body: "kh-topic-map-drawer" }}
      >
        <SummaryTopicMap
          {...map}
          showScrollButtons={false}
          onSelect={(index) => {
            drawer.close();
            onSelect(index);
          }}
        />
      </Drawer>
    </div>
  );
}
