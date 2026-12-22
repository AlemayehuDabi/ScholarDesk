import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** tailwind-merge, told about the app's own corner sizes (index.css) so a caller's `rounded-full` replaces them. */
const twMerge = extendTailwindMerge({ extend: { classGroups: { rounded: [{ rounded: ["control", "card"] }] } } });

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
