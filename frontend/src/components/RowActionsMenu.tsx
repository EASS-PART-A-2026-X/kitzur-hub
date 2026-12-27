/**
 * Overflow action menu of a record: edit, delete and any extra actions.
 */
import { ActionIcon, Menu } from "@mantine/core";
import { IconDotsVertical, IconPencil, IconTrash } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../config/constants";
import { MENU_TRANSITION } from "../config/menu";

interface RowActionsMenuProps {
  /** The trigger's accessible name, which says what the actions apply to. */
  label: string;
  /** Icon size; larger beside a page title. */
  iconSize?: number;
  className?: string;
  /** Left out for a record that cannot be edited. */
  onEdit?: () => void;
  onDelete: () => void;
  /** Extra `Menu.Item`s, shown under a divider. */
  children?: ReactNode;
}

/**
 * Render the row overflow menu. Delete sits behind it so a stray click cannot start one.
 *
 * @param props The label, look, handlers and extra items.
 * @returns The menu.
 */
export function RowActionsMenu({
  label,
  iconSize = ICON_SIZE.TEXT,
  className,
  onEdit,
  onDelete,
  children,
}: RowActionsMenuProps) {
  const { t } = useTranslation();
  return (
    <Menu position="bottom-end" transitionProps={MENU_TRANSITION}>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" className={className} aria-label={label}>
          <IconDotsVertical size={iconSize} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {onEdit && (
          <Menu.Item
            leftSection={<IconPencil size={ICON_SIZE.MENU} aria-hidden />}
            onClick={onEdit}
          >
            {t("common.edit")}
          </Menu.Item>
        )}
        <Menu.Item
          color="red"
          leftSection={<IconTrash size={ICON_SIZE.MENU} aria-hidden />}
          onClick={onDelete}
        >
          {t("common.delete")}
        </Menu.Item>
        {children && <Menu.Divider />}
        {children}
      </Menu.Dropdown>
    </Menu>
  );
}
