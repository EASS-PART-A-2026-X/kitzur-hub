/**
 * The draggable "send to KitzurHub" bookmark, built for this Hub's own address.
 */
import { Button } from "@mantine/core";
import { IconBookmark } from "@tabler/icons-react";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { ZOOM_HANDOFF } from "../config/zoomHandoff";
import { buildBookmarklet } from "../lib/zoomBookmarklet";

/**
 * A button the user drags to the bookmarks bar.
 *
 * Developer note: React 19 refuses `javascript:` URLs in `href`, so the address is set on the
 * DOM node directly. A click here would only run the bookmarklet on the Hub, so it is ignored
 * and the label tells the user to drag it instead.
 *
 * @returns The bookmark button.
 */
export function BookmarkletLink() {
  const { t } = useTranslation();
  const ref = useRef<HTMLAnchorElement>(null);
  const href = useMemo(
    () =>
      buildBookmarklet({
        hubUrl: `${window.location.origin}${ROUTES.zoomImport}`,
        handoff: ZOOM_HANDOFF,
        messages: {
          notZoom: t("zoomImport.notZoom"),
          noId: t("zoomImport.noId"),
          failed: t("zoomImport.failed"),
          noTranscript: t("zoomImport.noTranscript"),
          tooLong: t("zoomImport.tooLong"),
        },
      }),
    [t],
  );

  useEffect(() => {
    ref.current?.setAttribute("href", href);
  }, [href]);

  return (
    <Button
      component="a"
      size="lg"
      ref={ref}
      leftSection={<IconBookmark size={ICON_SIZE.TEXT} aria-hidden />}
      title={t("zoomImport.dragHint")}
      onClick={(event) => event.preventDefault()}
    >
      {t("zoomImport.bookmarklet")}
    </Button>
  );
}
