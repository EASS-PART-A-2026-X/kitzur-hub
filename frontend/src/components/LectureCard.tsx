/**
 * One lecture on the lectures page: a rounded card that opens the lecture, with a settings menu.
 */
import { ActionIcon, Menu } from "@mantine/core";
import { IconPencil, IconSettings, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Lecture } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { formatNumericDate } from "../lib/dates";
import { dirOf } from "../lib/text";

/** Card numbers are zero-padded to two digits, like the rest of the app's lecture numbering. */
const NUMBER_DIGITS = 2;

/** A short pop keeps the menu feeling attached to the gear without slowing the user down. */
const MENU_TRANSITION = { transition: "pop", duration: 150 } as const;

interface LectureCardProps {
  lecture: Lecture;
  /** Position in the course, from 1. */
  number: number;
  onEdit: (lecture: Lecture) => void;
  onDelete: (lecture: Lecture) => void;
}

/**
 * Render a lecture card.
 *
 * Developer note: the title link stretches over the whole card through CSS, so the gear button
 * stays a sibling of the link (a button inside a link is invalid HTML) yet the card clicks through.
 *
 * @param props The lecture, its position and the edit and delete handlers.
 * @returns The card.
 */
export function LectureCard({ lecture, number, onEdit, onDelete }: LectureCardProps) {
  const { t } = useTranslation();
  return (
    <article className="kh-lecture-card">
      <span className="kh-num kh-lecture-card-num">
        {String(number).padStart(NUMBER_DIGITS, "0")}
      </span>
      <div className="kh-lecture-card-head">
        <Link
          to={ROUTES.lecture(lecture.course_id, lecture.id)}
          className="kh-lecture-card-link"
          dir={dirOf(lecture.title)}
        >
          {lecture.title}
        </Link>
        <Menu position="bottom-end" transitionProps={MENU_TRANSITION}>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              className="kh-lecture-card-gear"
              aria-label={t("lectures.settingsLabel", { title: lecture.title })}
            >
              <IconSettings size={ICON_SIZE.TEXT} aria-hidden />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconPencil size={ICON_SIZE.MENU} />}
              onClick={() => onEdit(lecture)}
            >
              {t("common.edit")}
            </Menu.Item>
            <Menu.Item
              color="red"
              leftSection={<IconTrash size={ICON_SIZE.MENU} />}
              onClick={() => onDelete(lecture)}
            >
              {t("common.delete")}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      <span className="kh-lecture-card-date kh-facts">
        <span>
          {lecture.held_on ? (
            <span className="kh-num">{formatNumericDate(lecture.held_on, true)}</span>
          ) : (
            t("lectures.noDate")
          )}
        </span>
        <span>{t(lecture.analyzed ? "desk.analyzed" : "desk.notAnalyzed")}</span>
      </span>
    </article>
  );
}
