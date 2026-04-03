import { useState } from "react";

export default function NumField({
  label,
  value,
  onChange,
  step,
  title,
  suffix,
}: {
  label: string;
  value: number | null;
  onChange: (v: number) => void;
  step?: number;
  title?: string;
  suffix?: string;
}) {
  const [text, setText] = useState(value != null ? String(value) : "");

  // Sync from parent when value changes externally
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    if (value == null) {
      setText("");
    } else {
      const n = parseFloat(text);
      if (Number.isNaN(n) || n !== value) {
        setText(String(value));
      }
    }
  }

  return (
    <label className="num-field" title={title}>
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseFloat(e.target.value);
          if (!Number.isNaN(n)) onChange(n);
        }}
        onBlur={() => {
          setText(value != null ? String(value) : "");
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const s = step ?? 0.1;
            const base = value ?? 0;
            const next = Math.round((base + (e.key === "ArrowUp" ? s : -s)) * 1e6) / 1e6;
            onChange(next);
          }
        }}
      />
      {suffix && <span className="num-field-suffix">{suffix}</span>}
    </label>
  );
}
