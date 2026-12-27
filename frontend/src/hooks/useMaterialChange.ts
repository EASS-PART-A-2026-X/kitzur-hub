/**
 * Changing a stored material from the page, with undo when the change erases its exam date.
 */
import { useTranslation } from "react-i18next";
import { MATERIAL_KIND } from "../api/generated";
import type { Material, MaterialUpdate } from "../api/types";
import { useUpdateMaterial } from "./useMaterials";
import { useNotify } from "./useNotify";

/**
 * Hook returning a function that saves a change of a material's kind or date.
 *
 * Developer note: the server clears the exam date when a past exam becomes a syllabus, since a
 * syllabus has none. The date is shown nowhere after that, so the toast is the way back to it.
 *
 * @param courseId The materials' course.
 * @returns `changeMaterial(material, changes)`; a failure is reported in a toast.
 */
export function useMaterialChange(courseId: number) {
  const { t } = useTranslation();
  const notify = useNotify();
  const update = useUpdateMaterial(courseId, notify.error);

  return async (material: Material, changes: MaterialUpdate) => {
    const { id: materialId, kind, exam_year, exam_term } = material;
    // The mutation already reported a failure.
    const saved = await update.mutateAsync({ materialId, changes }).catch(() => null);
    const hadDate = exam_year != null || exam_term != null;
    if (!saved || !hadDate || saved.kind === MATERIAL_KIND.PAST_EXAM) return;
    notify.successWithUndo(
      t("materials.dateCleared", { kind: t(`materials.kinds.${saved.kind}`) }),
      () => update.mutate({ materialId, changes: { kind, exam_year, exam_term } }),
    );
  };
}
