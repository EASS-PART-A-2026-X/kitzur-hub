/**
 * The Desk's syllabus button: opens the uploaded syllabus, or leads to the page that uploads one.
 */
import { Button } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconBook, IconUpload } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { MATERIAL_KIND } from "../api/generated";
import { ICON_SIZE, ROUTES } from "../config/constants";
import { useMaterials } from "../hooks/useMaterials";
import { MaterialPreviewModal } from "./MaterialPreviewModal";

/**
 * Render the button that matches what the course has.
 *
 * Developer note: when the materials cannot load, nobody knows whether a syllabus exists, so the
 * button names the materials page instead of asking for an upload.
 *
 * @param props The open course's id.
 * @returns The button, with the syllabus dialog when there is one.
 */
export function DeskSyllabusButton({ courseId }: { courseId: number }) {
  const { t } = useTranslation();
  const materials = useMaterials(courseId);
  const [reading, read] = useDisclosure(false);
  // The list is newest first, so a replaced syllabus wins over the old file.
  const syllabus = materials.data?.find(({ kind }) => kind === MATERIAL_KIND.SYLLABUS);
  const openIcon = <IconBook size={ICON_SIZE.TEXT} aria-hidden />;

  if (syllabus || materials.isPending) {
    return (
      <>
        <Button
          variant="default"
          size="sm"
          className="kh-desk-syllabus"
          disabled={!syllabus}
          leftSection={openIcon}
          onClick={read.open}
        >
          {t("desk.syllabusButton")}
        </Button>
        <MaterialPreviewModal
          materialId={syllabus && reading ? syllabus.id : null}
          onClose={read.close}
        />
      </>
    );
  }
  return (
    <Button
      component={Link}
      to={ROUTES.section(courseId, "materials")}
      variant="default"
      size="sm"
      className="kh-desk-syllabus"
      leftSection={materials.data ? <IconUpload size={ICON_SIZE.TEXT} aria-hidden /> : openIcon}
    >
      {t(materials.data ? "desk.syllabusUpload" : "nav.sections.materials")}
    </Button>
  );
}
