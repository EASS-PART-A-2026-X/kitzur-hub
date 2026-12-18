/**
 * The open course as a menu button that lists the other courses and "new course".
 */
import { Menu, UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconChevronDown, IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import type { Course } from "../../api/types";
import { ICON_SIZE, ROUTES } from "../../config/constants";
import { COURSE_MENU_POSITION, RAIL_MENU_WIDTH } from "../../config/shell";
import { dirOf } from "../../lib/text";
import { CourseFormModal } from "../CourseFormModal";

/**
 * Render the course switcher.
 *
 * @param props The open course, every course, and whether the sidebar is a rail (the button shows
 *   only its chevron, and the menu opens beside it at a fixed width).
 * @returns The switcher.
 */
export function CourseSwitcher({
  course,
  courses,
  rail,
}: {
  course: Course;
  courses: Course[];
  rail: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [creating, create] = useDisclosure(false);
  const others = courses.filter((other) => other.id !== course.id);

  return (
    <>
      <Menu
        position={rail ? COURSE_MENU_POSITION.RAIL : COURSE_MENU_POSITION.FULL}
        width={rail ? RAIL_MENU_WIDTH : "target"}
      >
        <Menu.Target>
          <UnstyledButton className="kh-switcher" aria-label={t("nav.switchCourse")}>
            <span className="kh-switcher-text">
              <span className="kh-truncate kh-strong" dir={dirOf(course.name)}>
                {course.name}
              </span>
              <span className="kh-switcher-code" dir={dirOf(course.code)}>
                {course.code}
              </span>
            </span>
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
            </Menu.Item>
          ))}
          {others.length > 0 && <Menu.Divider />}
          <Menu.Item leftSection={<IconPlus size={ICON_SIZE.MENU} />} onClick={create.open}>
            {t("nav.newCourse")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <CourseFormModal
        opened={creating}
        onClose={create.close}
        onSaved={(saved) => navigate(ROUTES.course(saved.id))}
      />
    </>
  );
}
