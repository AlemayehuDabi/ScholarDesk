import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** tailwind-merge, told about the app's own corner and control sizes (index.css) so a caller's `rounded-full` or `h-10`
 *  replaces them. */
const twMerge = extendTailwindMerge({ extend: { classGroups: { rounded: [{ rounded: ["control", "card", "tool"] }], h: [{ h: ["tool", "bar", "head"] }], w: [{ w: ["tool", "panel", "menu", "rail", "list"] }], size: [{ size: ["tool"] }], "min-w": [{ "min-w": ["tool"] }] } } });

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
