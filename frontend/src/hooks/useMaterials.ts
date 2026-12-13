/**
 * Course material hooks: list, text preview, upload, change kind and delete.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, postMultipart, request } from "../api/client";
import { queryKeys } from "../api/keys";
import type {
  ExamTerm,
  Material,
  MaterialDetail,
  MaterialKind,
  MaterialUpdate,
} from "../api/types";
import { HTTP_METHOD, LIST_PAGE_SIZE } from "../config/constants";

/**
 * List a course's materials, newest first.
 *
 * @param courseId Course id.
 * @returns The query for the material list.
 */
export function useMaterials(courseId: number) {
  return useQuery({
    queryKey: queryKeys.materials.byCourse(courseId),
    queryFn: (): Promise<Material[]> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/courses/{course_id}/materials", {
          params: { path: { course_id: courseId }, query: { limit: LIST_PAGE_SIZE } },
        }),
      ),
  });
}

/**
 * Load one material with its extracted text, only while `enabled`.
 *
 * @param materialId Material id, or null when nothing is selected.
 * @returns The query for that material.
 */
export function useMaterial(materialId: number | null) {
  return useQuery({
    queryKey: queryKeys.materials.detail(materialId ?? 0),
    enabled: materialId !== null,
    queryFn: (): Promise<MaterialDetail> =>
      request(HTTP_METHOD.GET, () =>
        api.GET("/materials/{material_id}", {
          params: { path: { material_id: materialId ?? 0 } },
        }),
      ),
  });
}

/**
 * Refetch material queries after a write, and the course's exam template state, whose past
 * exam count follows the materials.
 *
 * @param courseId The course the materials belong to.
 * @returns The invalidation function.
 */
function useInvalidateMaterials(courseId: number) {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.materials.all }),
      client.invalidateQueries({ queryKey: queryKeys.examTemplate(courseId) }),
    ]);
}

/** What the uploaded files are: a kind, and for a past exam an optional year and term. */
interface UploadFields {
  kind: MaterialKind;
  examYear: number | null;
  examTerm: ExamTerm | null;
}

/** Variables for useUploadMaterial: the file and what it was dropped as. */
interface MaterialUploadVars {
  file: File;
  fields: UploadFields;
}

/**
 * Upload one file as a syllabus or past exam.
 *
 * Developer note: the kind, year and term travel with each file instead of living in the hook's options.
 * A mutation reads its latest options when it starts, so files still waiting in the queue
 * would otherwise take whatever kind is selected when their turn comes.
 *
 * @param courseId Target course.
 * @returns The mutation; call `mutateAsync({ file, fields })`; the year and term are sent only when set.
 */
export function useUploadMaterial(courseId: number) {
  const invalidate = useInvalidateMaterials(courseId);
  return useMutation({
    mutationFn: ({
      file,
      fields: { kind, examYear, examTerm },
    }: MaterialUploadVars): Promise<Material> =>
      postMultipart<Material>(`/courses/${courseId}/materials`, {
        file,
        kind,
        ...(examYear !== null && { exam_year: String(examYear) }),
        ...(examTerm !== null && { exam_term: examTerm }),
      }),
    onSettled: invalidate,
  });
}

/** Variables for useUpdateMaterial. */
interface MaterialUpdateVars {
  materialId: number;
  changes: MaterialUpdate;
}

/**
 * Change a material's kind, display name or past exam year and term.
 *
 * @param courseId The course the material belongs to.
 * @returns The mutation; call `mutate({ materialId, changes })`.
 */
export function useUpdateMaterial(courseId: number) {
  const invalidate = useInvalidateMaterials(courseId);
  return useMutation({
    mutationFn: ({ materialId, changes }: MaterialUpdateVars): Promise<Material> =>
      request(HTTP_METHOD.PATCH, () =>
        api.PATCH("/materials/{material_id}", {
          params: { path: { material_id: materialId } },
          body: changes,
        }),
      ),
    onSettled: invalidate,
  });
}

/**
 * Delete a material.
 *
 * @param courseId The course the material belongs to.
 * @returns The mutation; call `mutate(materialId)`.
 */
export function useDeleteMaterial(courseId: number) {
  const invalidate = useInvalidateMaterials(courseId);
  return useMutation({
    mutationFn: (materialId: number): Promise<void> =>
      request(HTTP_METHOD.DELETE, () =>
        api.DELETE("/materials/{material_id}", { params: { path: { material_id: materialId } } }),
      ),
    onSettled: invalidate,
  });
}
