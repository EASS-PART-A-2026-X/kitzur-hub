/**
 * The "new course" form of the side column.
 */
import { useNavigate } from "react-router";
import { ROUTES } from "../../config/constants";
import { CourseFormModal } from "../CourseFormModal";

/**
 * Create a course and open it.
 *
 * Developer note: a sidebar renders this beside the phone Drawer, never inside it. Inside, the
 * Escape that closes the Drawer would also throw away the half-filled form.
 *
 * @param props Modal state.
 * @returns The modal.
 */
export function NewCourseModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <CourseFormModal
      opened={opened}
      onClose={onClose}
      onSaved={(saved) => navigate(ROUTES.course(saved.id))}
    />
  );
}
