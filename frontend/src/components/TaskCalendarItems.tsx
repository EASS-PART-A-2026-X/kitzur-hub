/**
 * Menu items that add a task deadline to the user's calendar: Google Calendar or an .ics file.
 */
import { Menu } from "@mantine/core";
import { IconBrandGoogle, IconDownload } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../api/types";
import { ICS_EXTENSION, ICS_MIME, ICS_UID_DOMAIN, TASK_EXPORT_PREFIX } from "../config/calendar";
import { ICON_SIZE } from "../config/constants";
import { downloadText, googleCalendarUrl, icsEvent } from "../lib/calendarExport";

interface TaskCalendarItemsProps {
  task: Task;
  /** The task deadline, passed apart so the items only render for tasks that have one. */
  dueAt: string;
}

/**
 * Render the add-to-calendar items of one task's menu.
 *
 * @param props The task and its deadline.
 * @returns The menu items under their label.
 */
export function TaskCalendarItems({ task, dueAt }: TaskCalendarItemsProps) {
  const { t } = useTranslation();

  /** Download the deadline as a one-event iCalendar file. */
  const downloadIcs = () => {
    const name = `${TASK_EXPORT_PREFIX}${task.id}`;
    const ics = icsEvent({
      uid: `${name}@${ICS_UID_DOMAIN}`,
      title: task.title,
      dueAt,
      now: new Date(),
    });
    downloadText(`${name}${ICS_EXTENSION}`, ics, ICS_MIME);
  };

  return (
    <>
      <Menu.Label>{t("tasks.addToCalendar")}</Menu.Label>
      <Menu.Item
        component="a"
        href={googleCalendarUrl(task.title, dueAt)}
        target="_blank"
        rel="noopener noreferrer"
        leftSection={<IconBrandGoogle size={ICON_SIZE.MENU} aria-hidden />}
      >
        {t("tasks.googleCalendar")}
      </Menu.Item>
      <Menu.Item
        leftSection={<IconDownload size={ICON_SIZE.MENU} aria-hidden />}
        onClick={downloadIcs}
      >
        {t("tasks.downloadIcs")}
      </Menu.Item>
    </>
  );
}
