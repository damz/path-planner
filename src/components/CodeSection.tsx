import { ChevronDown, ChevronRight } from "@untitledui/icons";
import { useState } from "react";
import CodeField from "./CodeField";

/** A collapsible code box. A dot in the header marks a box that holds code. */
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
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="section-header">
        <h3>
          <button
            type="button"
            className="code-toggle"
            aria-expanded={open}
            onClick={() => { setOpen(!open); }}
          >
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            {title}
            {value.trim() !== "" && <span className="code-dot" title="Has code" />}
          </button>
        </h3>
      </div>
      {open && <CodeField key={fieldKey} value={value} placeholder={placeholder} onChange={onChange} />}
    </>
  );
}
