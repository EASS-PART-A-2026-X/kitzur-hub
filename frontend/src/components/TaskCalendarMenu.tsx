/**
 * Row menu that adds a task deadline to the user's calendar: Google Calendar or a downloaded .ics file.
 */
import { ActionIcon, Menu } from "@mantine/core";
import { IconBrandGoogle, IconCalendarPlus, IconDownload } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Task } from "../api/types";
import { ICS_EXTENSION, ICS_MIME, ICS_UID_DOMAIN, TASK_EXPORT_PREFIX } from "../config/calendar";
import { ICON_SIZE } from "../config/constants";
import { MENU_TRANSITION } from "../config/menu";
import { downloadText, googleCalendarUrl, icsEvent } from "../lib/calendarExport";

interface TaskCalendarMenuProps {
  task: Task;
  /** The task deadline, passed apart so the menu only renders for tasks that have one. */
  dueAt: string;
}

/**
 * Render the add-to-calendar menu of one task.
 *
 * @param props The task and its deadline.
 * @returns The menu.
 */
export function TaskCalendarMenu({ task, dueAt }: TaskCalendarMenuProps) {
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
    <Menu position="bottom-end" transitionProps={MENU_TRANSITION}>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("tasks.addToCalendar", { title: task.title })}
        >
          <IconCalendarPlus size={ICON_SIZE.TEXT} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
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
      </Menu.Dropdown>
    </Menu>
  );
}
