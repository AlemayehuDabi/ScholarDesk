import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

/** A numeric input that lets the user clear and retype freely. The value is clamped when they leave the
 *  field (or submit), never on each keystroke. */
export function NumberField({ value, onChange, min, max, label, className }: {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = (raw: string) => {
    const n = Math.min(max, Math.max(min, Math.round(Number(raw)) || min));
    setText(String(n));
    onChange(n);
  };
  return (
    <input
      type="number" inputMode="numeric" aria-label={label} min={min} max={max} value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Math.round(Number(e.target.value));
        if (e.target.value !== "" && n >= min && n <= max) onChange(n); // valid values apply immediately
      }}
      onBlur={(e) => commit(e.target.value)}
      className={cn("w-full rounded-md border border-border bg-surface px-2 py-2", className)}
    />
  );
}
