import { Flex, Text, TextInput } from "@sanity/ui";
import { set, unset, type StringInputProps } from "sanity";

import { isHex } from "../configuration/design";

/**
 * A colour as a six-digit hex value, with the browser's colour picker (its swatch) beside the text. Anything else
 * can't be saved: validation refuses it, and the website ignores it.
 */
export function ColorInput(props: StringInputProps) {
  const { value, onChange, readOnly, elementProps } = props;
  const valid = isHex(value);
  return (
    <Flex gap={3} align="center">
      <input
        type="color"
        aria-label="Pick a colour"
        value={valid ? value.toLowerCase() : "#ffffff"}
        disabled={readOnly}
        onChange={(event) => onChange(set(event.currentTarget.value.toLowerCase()))}
        style={{ width: 40, height: 36, padding: 0, border: 0, background: "none", cursor: readOnly ? "default" : "pointer" }}
      />
      <TextInput
        {...elementProps}
        value={value ?? ""}
        placeholder="Default"
        readOnly={readOnly}
        onChange={(event) => {
          const next = event.currentTarget.value.trim();
          onChange(next ? set(next) : unset());
        }}
      />
      {!value && (
        <Text size={1} muted style={{ whiteSpace: "nowrap" }}>
          Default
        </Text>
      )}
    </Flex>
  );
}
