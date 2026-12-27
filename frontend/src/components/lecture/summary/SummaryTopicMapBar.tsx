/**
 * The topic map on narrow screens: a small sticky button that opens the same list from the bottom.
 */
import { Button, Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { SummaryTopicMap } from "./SummaryTopicMap";

/**
 * Sticky button and its drawer; choosing an entry closes the drawer and scrolls to it.
 *
 * @param props The same entries, current index and select handler as the topic map itself.
 * @returns The bar, which the stylesheet hides where the map has its own column.
 */
export function SummaryTopicMapBar({ onSelect, ...map }: ComponentProps<typeof SummaryTopicMap>) {
  const { t } = useTranslation();
  const [opened, drawer] = useDisclosure(false);
  return (
    <div className="kh-topic-map-bar">
      <Button variant="default" aria-haspopup="dialog" onClick={drawer.open}>
        {t("lectureAnalysis.topicMap")}
      </Button>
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
          onSelect={(index) => {
            drawer.close();
            onSelect(index);
          }}
        />
      </Drawer>
    </div>
  );
}
