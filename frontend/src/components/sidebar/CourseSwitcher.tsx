/**
 * The open course (or a "choose a course" prompt) as a menu button that lists the other courses
 * and "new course".
 */
import { Menu, UnstyledButton, VisuallyHidden } from "@mantine/core";
import { IconChevronDown, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course } from "../../api/types";
import { ICON_SIZE, ROUTES } from "../../config/constants";
import { MENU_TRANSITION } from "../../config/menu";
import { COURSE_MENU_POSITION, RAIL_MENU_WIDTH } from "../../config/shell";
import { dirOf } from "../../lib/text";

interface CourseSwitcherProps {
  /** The open course; none in the Control Center. */
  course?: Course;
  /** Every course. */
  courses: Course[];
  /** The sidebar is a rail: only the chevron shows, and the menu opens beside it. */
  rail?: boolean;
  /** Open the "new course" form. */
  onCreate: () => void;
}

/**
 * Render the course switcher.
 *
 * @param props The open course, every course, the rail state and the "new course" action.
 * @returns The switcher.
 */
export function CourseSwitcher({ course, courses, rail = false, onCreate }: CourseSwitcherProps) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const others = courses.filter((other) => other.id !== course?.id);

  return (
    <Menu
      opened={opened}
      onChange={setOpened}
      transitionProps={MENU_TRANSITION}
      position={rail ? COURSE_MENU_POSITION.RAIL : COURSE_MENU_POSITION.FULL}
      width={rail ? RAIL_MENU_WIDTH : "target"}
    >
      <Menu.Target>
        <UnstyledButton className="kh-switcher" data-opened={opened || undefined}>
          {/* The rail hides the visible text, so there the hidden one names the course. */}
          <VisuallyHidden>
            {t("nav.switchCourse")}: {rail && course?.name}
          </VisuallyHidden>
          {course ? (
            <span className="kh-switcher-text">
              <span className="kh-truncate kh-strong" dir={dirOf(course.name)}>
                {course.name}
              </span>
              <span className="kh-switcher-code" dir={dirOf(course.code)}>
                {course.code}
              </span>
            </span>
          ) : (
            <span className="kh-switcher-text kh-strong">{t("home.chooseCourse")}</span>
          )}
          <IconChevronDown size={ICON_SIZE.TEXT} className="kh-switcher-chevron" aria-hidden />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {others.map((other) => (
          <Menu.Item
            key={other.id}
            component={Link}
            to={ROUTES.course(other.id)}
            classNames={{ itemLabel: "kh-shrink" }}
          >
            <span className="kh-truncate" dir={dirOf(other.name)}>
              {other.name}
            </span>
            {/* Two courses may share a name, so the code and semester tell them apart. */}
            <span className="kh-facts kh-muted kh-small">
              <span>
                <bdi dir={dirOf(other.code)}>{other.code}</bdi>
              </span>
              <span>
                <bdi dir={dirOf(other.semester)}>{other.semester}</bdi>
              </span>
            </span>
          </Menu.Item>
        ))}
        {others.length > 0 && <Menu.Divider />}
        <Menu.Item leftSection={<IconPlus size={ICON_SIZE.MENU} aria-hidden />} onClick={onCreate}>
          {t("nav.newCourse")}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
