/**
 * Materials page: upload syllabus and past exams, check the extracted text, manage the list.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/errors";
import type { Material } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MaterialDateModal } from "../components/MaterialDateModal";
import { MaterialDuplicateNotice } from "../components/MaterialDuplicateNotice";
import { MaterialPreviewModal } from "../components/MaterialPreviewModal";
import { MaterialRow } from "../components/MaterialRow";
import { MaterialUploadForm } from "../components/MaterialUploadForm";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { UploadResults } from "../components/UploadResults";
import { API_ERROR_KIND } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import { useMaterialChange } from "../hooks/useMaterialChange";
import {
  useDeleteMaterial,
  useMaterials,
  useUpdateMaterial,
  useUploadMaterial,
} from "../hooks/useMaterials";
import { useNotify } from "../hooks/useNotify";
import { usePageTitle } from "../hooks/usePageTitle";
import { useUploadQueue } from "../hooks/useUploadQueue";
import { existingMaterialId } from "../lib/existingLecture";

/**
 * Upload materials through the stepped form and list everything uploaded so far.
 *
 * @returns The page content.
 */
export function MaterialsPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  usePageTitle(t("nav.sections.materials"), course.name);
  const notify = useNotify();
  const materials = useMaterials(course.id);
  const upload = useUploadMaterial(course.id);
  const changeMaterial = useMaterialChange(course.id);
  // Its own mutation: the date dialog shows its errors under the inputs, not in a toast.
  const updateDate = useUpdateMaterial(course.id);
  const remove = useDeleteMaterial(course.id, notify.error);
  // Each queued item carries the kind and date bound at the "upload" click, not the form's later state.
  const queue = useUploadQueue(upload.mutateAsync, (item) => item.file.name);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Material | null>(null);
  const [dating, setDating] = useState<Material | null>(null);

  /** Name the stored copy of a refused duplicate; null for other errors or an unknown copy. */
  const duplicateNotice = (row: (typeof queue.rows)[number]) => {
    const existingId = existingMaterialId(row.error);
    const existing = materials.data?.find((material) => material.id === existingId);
    if (!existing || !row.item) return null;
    return (
      <MaterialDuplicateNotice
        existing={existing}
        wanted={row.item.fields}
        onChange={(changes) => void changeMaterial(existing, changes)}
      />
    );
  };

  /** Delete the material chosen in the confirmation dialog. */
  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => notify.success(t("materials.deleted")),
      onSettled: () => setDeleting(null),
    });
  };

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.materials")}</PageTitle>
      <MaterialUploadForm
        key={course.id}
        onUpload={(items) => void queue.add(items)}
        onTooLarge={(names) => queue.reject(names, new ApiError(API_ERROR_KIND.TOO_LARGE, null))}
        onUnsupported={(names) =>
          queue.reject(names, new ApiError(API_ERROR_KIND.UNSUPPORTED, null))
        }
      />
      <UploadResults
        rows={queue.rows}
        linkFor={() => null}
        describeSuccess={(material) =>
          material.page_count
            ? t("materials.extractedFromPages", {
                extracted: t("materials.extracted", { count: material.char_count }),
                pages: t("forms.materials.fromPages", { count: material.page_count }),
              })
            : t("materials.extracted", { count: material.char_count })
        }
        renderError={duplicateNotice}
        onRetry={(key) => void queue.retry(key)}
        onRetryFailed={() => void queue.retryFailed()}
        onClear={queue.clearFinished}
      />
      <QueryState query={materials} empty={t("materials.empty")}>
        {(items) => (
          <ul className="kh-rows" aria-label={t("materials.listLabel")}>
            {items.map((material) => (
              <MaterialRow
                key={material.id}
                material={material}
                onKindChange={(kind) => void changeMaterial(material, { kind })}
                onEditDate={() => setDating(material)}
                onPreview={() => setPreviewId(material.id)}
                onDelete={() => setDeleting(material)}
              />
            ))}
          </ul>
        )}
      </QueryState>

      <MaterialPreviewModal materialId={previewId} onClose={() => setPreviewId(null)} />
      <MaterialDateModal
        key={dating?.id ?? 0}
        material={dating}
        saving={updateDate.isPending}
        onSave={(changes, onError) =>
          dating &&
          updateDate.mutate(
            { materialId: dating.id, changes },
            {
              onSuccess: () => {
                notify.success(t("exams.dateSaved"));
                setDating(null);
              },
              onError,
            },
          )
        }
        onClose={() => setDating(null)}
      />
      <ConfirmDialog
        opened={deleting !== null}
        title={t("materials.deleteTitle")}
        message={t("materials.deleteConfirm", { name: deleting?.filename ?? "" })}
        loading={remove.isPending}
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
