/**
 * The exam's rules as an editable list of lines.
 */
import { ActionIcon, Group, Stack, TextInput, UnstyledButton } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ICON_SIZE } from "../../config/constants";
import { TEMPLATE_RULE_MAX, TEMPLATE_RULES_MAX } from "../../config/exams";

interface TemplateRulesEditorProps {
  rules: readonly string[];
  /** Mark the rules that are still empty. */
  markEmpty: boolean;
  onLeaveRule: () => void;
  onChange: (rules: string[]) => void;
}

/**
 * Add, edit and remove the exam's rules, such as "no notes allowed".
 *
 * Developer note: rules are plain strings without ids, so each row gets a local key that
 * follows it through removals; only this list changes the rules while it is mounted.
 *
 * @param props The rules, whether to mark empty ones, and the handlers.
 * @returns The rules list.
 */
export function TemplateRulesEditor(props: TemplateRulesEditorProps) {
  const { rules, onChange } = props;
  const { t } = useTranslation();
  const [keys, setKeys] = useState(() => rules.map((_, at) => at));
  const nextKey = useRef(rules.length);

  /** Append an empty rule. */
  const add = () => {
    setKeys([...keys, nextKey.current]);
    nextKey.current += 1;
    onChange([...rules, ""]);
  };
  /** Remove the rule at a position. */
  const remove = (position: number) => {
    setKeys(keys.filter((_, at) => at !== position));
    onChange(rules.filter((_, at) => at !== position));
  };

  return (
    <Stack gap="xs">
      <h3 className="kh-eyebrow">{t("exams.editor.rules")}</h3>
      {rules.map((rule, index) => {
        const n = index + 1;
        return (
          <Group key={keys[index]} gap="sm" wrap="nowrap" align="flex-end">
            <TextInput
              aria-label={t("exams.editor.rule", { n })}
              dir="auto"
              className="kh-grow"
              maxLength={TEMPLATE_RULE_MAX}
              value={rule}
              error={props.markEmpty && !rule.trim()}
              onBlur={props.onLeaveRule}
              onChange={(event) =>
                onChange(rules.map((r, i) => (i === index ? event.currentTarget.value : r)))
              }
            />
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              aria-label={t("exams.editor.removeRule", { n })}
              onClick={() => remove(index)}
            >
              <IconTrash size={ICON_SIZE.MENU} aria-hidden />
            </ActionIcon>
          </Group>
        );
      })}
      {rules.length < TEMPLATE_RULES_MAX && (
        <UnstyledButton className="kh-text-action kh-self-start" onClick={add}>
          {t("exams.editor.addRule")}
        </UnstyledButton>
      )}
    </Stack>
  );
}
