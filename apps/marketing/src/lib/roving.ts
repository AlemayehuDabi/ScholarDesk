import type { KeyboardEvent } from "react";

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/** Where an arrow key moves the selection in a list of tabs or radio buttons, or null. */
export function rovingTarget(
  event: KeyboardEvent<HTMLElement>,
  index: number,
  count: number,
): number | null {
  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
  const horizontal: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
  const step = STEPS[event.key] ?? horizontal[event.key];
  return step === undefined ? null : (index + step + count) % count;
}
