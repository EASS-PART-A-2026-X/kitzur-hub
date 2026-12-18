/**
 * Course switcher: the open course (or a "choose a course" prompt) as a menu button listing the
 * other courses and "new course".
 */
import { Menu, UnstyledButton } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconChevronDown, IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import type { Course } from "../api/types";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { dirOf } from "../lib/text";
import { CourseFormModal } from "./CourseFormModal";

/**
 * The open course as a menu button that lists the other courses and "new course".
 *
 * @param props The open course (none in the Control Center) and every course.
 * @returns The switcher.
 */
export function CourseSwitcher({ course, courses }: { course?: Course; courses: Course[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [creating, create] = useDisclosure(false);
  const others = courses.filter((other) => other.id !== course?.id);

  return (
    <>
      <Menu position="bottom-start" width="target">
        <Menu.Target>
          <UnstyledButton className="kh-switcher" aria-label={t("nav.switchCourse")}>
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
