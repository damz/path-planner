import { Plus } from "@untitledui/icons";
import { useState } from "react";
import CodeField from "./CodeField";

/**
 * A code box for a segment. Without code it is a link that adds one; with code
 * it is the box under its heading.
 */
export default function CodeSection({
  title,
  value,
  fieldKey,
  placeholder,
  onChange,
}: {
  title: string;
  value: string;
  /** Changes when the box shows another segment's code. */
  fieldKey: string;
  placeholder?: string;
  onChange: (code: string) => void;
}) {
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const adding = addingKey === fieldKey;

  if (value.trim() === "" && !adding) {
    return (
      <button
        type="button"
        className="code-add"
        onClick={() => { setAddingKey(fieldKey); }}
      >
        <Plus size={14} /> Add {title.toLowerCase()}
      </button>
    );
  }
  return (
    <>
      <div className="section-header">
        <h3>{title}</h3>
      </div>
      <CodeField key={fieldKey} value={value} placeholder={placeholder} autoFocus={adding} onChange={onChange} />
    </>
  );
}
