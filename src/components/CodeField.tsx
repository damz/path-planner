import { useEffect, useRef } from "react";

const COMMIT_DELAY_MS = 400;

/**
 * Uncontrolled textarea. Edits commit after a pause or on blur. Remote changes
 * replace the text only while the field is not focused.
 */
export default function CodeField({
  value,
  placeholder,
  autoFocus = false,
  onChange,
}: {
  value: string;
  placeholder?: string;
  autoFocus?: boolean;
  onChange: (code: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.value !== value) {
      el.value = value;
    }
  }, [value]);

  useEffect(() => () => { window.clearTimeout(timer.current); }, []);

  function commit() {
    window.clearTimeout(timer.current);
    const el = ref.current;
    if (el && el.value !== value) onChangeRef.current(el.value);
  }

  return (
    <textarea
      ref={ref}
      className="code-field"
      defaultValue={value}
      placeholder={placeholder}
      spellCheck={false}
      autoFocus={autoFocus}
      rows={4}
      onChange={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(commit, COMMIT_DELAY_MS);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Tab" && !e.shiftKey) {
          e.preventDefault();
          const el = e.currentTarget;
          el.setRangeText("    ", el.selectionStart, el.selectionEnd, "end");
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }}
    />
  );
}
