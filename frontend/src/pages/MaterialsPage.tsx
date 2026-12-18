/**
 * Materials page: upload syllabus and past exams, check the extracted text, manage the list.
 */
import { Group, SegmentedControl, Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/errors";
import { MATERIAL_KIND, MaterialKindValues } from "../api/generated";
import type { Material, MaterialKind } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { type ExamDate, ExamDateFields } from "../components/ExamDateFields";
import { FileDropZone } from "../components/FileDropZone";
import { MaterialDateModal } from "../components/MaterialDateModal";
import { MaterialPreviewModal } from "../components/MaterialPreviewModal";
import { MaterialRow } from "../components/MaterialRow";
import { PageTitle } from "../components/PageTitle";
import { QueryState } from "../components/QueryState";
import { UploadResults } from "../components/UploadResults";
import { API_ERROR_KIND, MATERIAL_EXTENSIONS } from "../config/constants";
import { useCurrentCourse } from "../hooks/useCourseRoute";
import {
  useDeleteMaterial,
  useMaterials,
  useUpdateMaterial,
  useUploadMaterial,
} from "../hooks/useMaterials";
import { useNotify } from "../hooks/useNotify";
import { fileName, useUploadQueue } from "../hooks/useUploadQueue";
import { isMaterialKind } from "../lib/guards";

/** No past exam date chosen. */
const NO_DATE: ExamDate = { examYear: null, examTerm: null };

/**
 * Upload materials of the chosen kind and list everything uploaded so far.
 *
 * @returns The page content.
 */
export function MaterialsPage() {
  const { t } = useTranslation();
  const course = useCurrentCourse();
  const notify = useNotify();
  const [kind, setKind] = useState<MaterialKind>(MATERIAL_KIND.SYLLABUS);
  const [date, setDate] = useState<ExamDate>(NO_DATE);
  const pastExam = kind === MATERIAL_KIND.PAST_EXAM;
  const materials = useMaterials(course.id);
  const upload = useUploadMaterial(course.id);
  const update = useUpdateMaterial(course.id);
  const remove = useDeleteMaterial(course.id);
  const fields = { kind, ...(pastExam ? date : NO_DATE) };
  // Each drop binds the kind, year and term selected at that moment; the queue keeps that closure per drop.
  const queue = useUploadQueue((file: File) => upload.mutateAsync({ file, fields }), fileName);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Material | null>(null);
  const [dating, setDating] = useState<Material | null>(null);

  /** Switch the upload kind; a syllabus has no exam date, so the date resets. */
  const changeKind = (value: string) => {
    if (!isMaterialKind(value)) return;
    setKind(value);
    setDate(NO_DATE);
  };

  /** Delete the material chosen in the confirmation dialog. */
  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => notify.success(t("materials.deleted")),
      onError: notify.error,
      onSettled: () => setDeleting(null),
    });
  };

  return (
    <div className="kh-page">
      <PageTitle>{t("nav.sections.materials")}</PageTitle>
      <Group gap="sm">
        <Text size="sm" fw={500}>
          {t("materials.uploadAs")}
        </Text>
        <SegmentedControl
          aria-label={t("materials.uploadAs")}
          value={kind}
          onChange={changeKind}
          data={MaterialKindValues.map((k) => ({ value: k, label: t(`materials.kinds.${k}`) }))}
        />
      </Group>
      {pastExam && <ExamDateFields value={date} onChange={setDate} />}
      <FileDropZone
        title={t(`materials.dropTitle.${kind}`)}
        hint={t("materials.dropHint", { formats: MATERIAL_EXTENSIONS.join(" ") })}
        onFiles={(files) => void queue.add(files)}
        onTooLarge={(names) => queue.reject(names, new ApiError(API_ERROR_KIND.TOO_LARGE, null))}
      />
      <UploadResults
        rows={queue.rows}
        linkFor={() => null}
        describeSuccess={(material) =>
          material.page_count
            ? t("materials.extractedFromPages", {
                count: material.char_count,
                pages: material.page_count,
              })
            : t("materials.extracted", { count: material.char_count })
        }
        onClear={queue.clearFinished}
      />
      <QueryState query={materials} empty={t("materials.empty")}>
        {(items) => (
          <ul className="kh-rows" aria-label={t("materials.listLabel")}>
            {items.map((material) => (
              <MaterialRow
                key={material.id}
                material={material}
                onKindChange={(value) =>
                  update.mutate(
                    { materialId: material.id, changes: { kind: value } },
                    { onError: notify.error },
                  )
                }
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
        saving={update.isPending}
        onSave={(changes, onError) =>
          dating &&
          update.mutate(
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
