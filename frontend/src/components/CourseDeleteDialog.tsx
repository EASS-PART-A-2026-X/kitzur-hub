/**
 * Course deletion dialog: lists everything that will be lost with real counts and requires
 * typing the course code before enabling permanent deletion.
 */
import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Course } from "../api/types";
import { type CourseDeleteCounts, useCourseDeleteSummary } from "../hooks/useCourseDeleteSummary";
import { dirOf } from "../lib/text";

interface CourseDeleteDialogProps {
  course: Course;
  opened: boolean;
  /** The delete is running: the dialog stays open until it ends. */
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Resources deleted with a course, mapped to their counted and word-only translation keys. */
const LOSS_ITEMS = [
  {
    key: "lectures",
    countKey: "forms.courseDelete.lectures",
    unknownKey: "forms.courseDelete.lecturesUnknown",
  },
  {
    key: "materials",
    countKey: "forms.courseDelete.materials",
    unknownKey: "forms.courseDelete.materialsUnknown",
  },
  {
    key: "tasks",
    countKey: "forms.courseDelete.tasks",
    unknownKey: "forms.courseDelete.tasksUnknown",
  },
  {
    key: "questions",
    countKey: "forms.courseDelete.questions",
    unknownKey: "forms.courseDelete.questionsUnknown",
  },
  {
    key: "mockExams",
    countKey: "forms.courseDelete.mockExams",
    unknownKey: "forms.courseDelete.mockExamsUnknown",
  },
] as const satisfies ReadonlyArray<{
  key: keyof CourseDeleteCounts;
  countKey: string;
  unknownKey: string;
}>;

/** Invisible direction marks, which a code pasted from Hebrew text often carries. */
const DIRECTION_MARKS = /\p{Bidi_Control}/gu;
const WHITESPACE_RUN = /\s+/g;

/**
 * Reduce a course code to what is visible on screen.
 *
 * @param code The stored or typed code.
 * @returns The code without direction marks, with single spaces.
 */
function visibleCode(code: string): string {
  return code.replace(DIRECTION_MARKS, "").replace(WHITESPACE_RUN, " ").trim();
}

/**
 * Confirm permanent deletion of a course by showing what will be lost and requiring its code.
 *
 * @param props The course, dialog state and action handlers.
 * @returns The modal.
 */
export function CourseDeleteDialog({
  course,
  opened,
  loading = false,
  onConfirm,
  onClose,
}: CourseDeleteDialogProps) {
  const { t } = useTranslation();
  const [typedCode, setTypedCode] = useState("");
  const counts = useCourseDeleteSummary(course.id, opened);

  useEffect(() => {
    if (!opened) setTypedCode("");
  }, [opened]);

  const typed = visibleCode(typedCode);
  const matches = typed !== "" && typed === visibleCode(course.code);
  const visibleItems = LOSS_ITEMS.filter((item) => counts[item.key] !== 0);
  const intro = t("courses.deleteConfirm", { name: course.name });
  const emptyNote = t("forms.courseDelete.emptyNote", { name: course.name });

  /** Close on request, unless the delete is running. */
  const requestClose = () => {
    if (!loading) onClose();
  };

  /** Confirm deletion on Enter only when the course code matches. */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!matches || loading) return;
    onConfirm();
  };

  return (
    <Modal
      opened={opened}
      onClose={requestClose}
      closeButtonProps={{ disabled: loading }}
      title={t("courses.deleteTitle")}
      centered
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          {visibleItems.length > 0 ? (
            <div>
              <Text dir={dirOf(intro)}>{intro}</Text>
              <ul className="kh-delete-loss-list" aria-label={t("forms.courseDelete.listLabel")}>
                {visibleItems.map((item) => {
                  const count = counts[item.key];
                  return (
                    <li key={item.key}>
                      {count === undefined ? t(item.unknownKey) : t(item.countKey, { count })}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <Text dir={dirOf(emptyNote)}>{emptyNote}</Text>
          )}
          <TextInput
            label={t("forms.courseDelete.codeLabel", { code: course.code })}
            value={typedCode}
            onChange={(event) => setTypedCode(event.currentTarget.value)}
            dir="auto"
            autoComplete="off"
            data-autofocus
          />
          <Group justify="flex-end">
            <Button variant="default" disabled={loading} onClick={requestClose}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="default"
              className="kh-danger-action"
              disabled={!matches}
              loading={loading}
            >
              {t("common.delete")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
