/**
 * Link field in the "Add lecture" dialog: paste a YouTube link and add it.
 */
import { Button, Group, TextInput } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";

interface LectureLinkFormProps {
  /** Called with the trimmed link; the field clears for the next one. */
  onSubmit: (url: string) => void;
  /** Reports whether the field currently contains an unsent link. */
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * A text field and an "Add" button for one video link.
 *
 * @param props Where to send the link and an optional dirty state callback.
 * @returns The form.
 */
export function LectureLinkForm({ onSubmit, onDirtyChange }: LectureLinkFormProps) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const link = url.trim();

  /** Update the draft link and report whether unsent input is present. */
  const handleChange = (value: string) => {
    setUrl(value);
    onDirtyChange?.(value.trim().length > 0);
  };

  /** Send the link and clear the field. */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!link) return;
    onSubmit(link);
    setUrl("");
    onDirtyChange?.(false);
  };

  return (
    <form onSubmit={submit}>
      <Group align="end" gap="sm" wrap="nowrap">
        <TextInput
          flex={1}
          label={t("lectures.linkLabel")}
          description={t("lectures.linkHint")}
          placeholder={t("lectures.linkPlaceholder")}
          dir="auto"
          inputMode="url"
          value={url}
          onChange={(event) => handleChange(event.currentTarget.value)}
        />
        <Button type="submit" disabled={!link}>
          {t("lectures.linkSubmit")}
        </Button>
      </Group>
    </form>
  );
}
