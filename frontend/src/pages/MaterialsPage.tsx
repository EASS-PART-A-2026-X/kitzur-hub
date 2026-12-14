/**
 * Materials page: upload syllabus and past exams, check the extracted text, manage the list.
 */
import { Button, Group, SegmentedControl, Select, Text } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/errors";
import { MATERIAL_KIND, MaterialKindValues } from "../api/generated";
import type { Material, MaterialKind } from "../api/types";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FileDropZone } from "../components/FileDropZone";
import { MaterialPreviewModal } from "../components/MaterialPreviewModal";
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
import { useUploadQueue } from "../hooks/useUploadQueue";
import { formatInstantDate } from "../lib/dates";
import { isMaterialKind } from "../lib/guards";
import { dirOf } from "../lib/text";

/** Fits the longest material kind label without truncating it. */
const KIND_SELECT_WIDTH = 130;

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
  const materials = useMaterials(course.id);
  const upload = useUploadMaterial(course.id, kind);
  const update = useUpdateMaterial();
  const remove = useDeleteMaterial();
  const queue = useUploadQueue(upload.mutateAsync);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Material | null>(null);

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
          onChange={(value) => isMaterialKind(value) && setKind(value)}
          data={MaterialKindValues.map((k) => ({ value: k, label: t(`materials.kinds.${k}`) }))}
        />
      </Group>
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
                onPreview={() => setPreviewId(material.id)}
                onDelete={() => setDeleting(material)}
              />
            ))}
          </ul>
        )}
      </QueryState>

      <MaterialPreviewModal materialId={previewId} onClose={() => setPreviewId(null)} />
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

interface MaterialRowProps {
  material: Material;
  onKindChange: (kind: MaterialKind) => void;
  onPreview: () => void;
  onDelete: () => void;
}

/**
 * One material: name, size, upload date, kind selector and actions.
 *
 * @param props The material and its handlers.
 * @returns The row.
 */
function MaterialRow({ material, onKindChange, onPreview, onDelete }: MaterialRowProps) {
  const { t, i18n } = useTranslation();
  return (
    <li>
      <div>
        <div className="kh-row-title" dir={dirOf(material.filename)}>
          {material.filename}
        </div>
        <div className="kh-row-meta">
          <span className="kh-figures">
            {material.page_count
              ? t("materials.pages", { count: material.page_count })
              : t("materials.textFile")}
          </span>
          <span className="kh-figures">{t("materials.chars", { count: material.char_count })}</span>
          <span className="kh-figures">
            {formatInstantDate(material.created_at, i18n.language)}
          </span>
        </div>
      </div>
      <div className="kh-row-actions">
        <Select
          aria-label={`${t("materials.kind")}: ${material.filename}`}
          w={KIND_SELECT_WIDTH}
          value={material.kind}
          allowDeselect={false}
          data={MaterialKindValues.map((k) => ({ value: k, label: t(`materials.kinds.${k}`) }))}
          onChange={(value) => isMaterialKind(value) && onKindChange(value)}
        />
        <Button
          variant="subtle"
          color="dark"
          aria-label={`${t("materials.preview")}: ${material.filename}`}
          onClick={onPreview}
        >
          {t("materials.preview")}
        </Button>
        <Button
          variant="subtle"
          color="dark"
          aria-label={`${t("common.delete")}: ${material.filename}`}
          onClick={onDelete}
        >
          {t("common.delete")}
        </Button>
      </div>
    </li>
  );
}
