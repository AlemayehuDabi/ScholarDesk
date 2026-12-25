import { Eyebrow } from "@/components/ui/eyebrow";
import type { Dictionary } from "@/i18n/dictionary";

/**
 * The landing page reads like a book: the contents list these chapters in page order,
 * and each chapter's section opens with the same number.
 */
export const CHAPTERS = [
  { number: "01", anchor: "create", topic: "create" },
  { number: "02", anchor: "refine", topic: "refine" },
  { number: "03", anchor: "ask", topic: "study" },
  { number: "04", anchor: "research", topic: "research" },
  { number: "05", anchor: "classroom", topic: "classroom" },
] as const satisfies readonly {
  number: string;
  anchor: string;
  topic: keyof Dictionary["nav"] & keyof Dictionary["meta"];
}[];

type Anchor = (typeof CHAPTERS)[number]["anchor"];

/** "01 — Create" above a chapter's heading. */
export function ChapterEyebrow({ anchor, t }: { anchor: Anchor; t: Dictionary }) {
  const chapter = CHAPTERS.find((item) => item.anchor === anchor);
  if (!chapter) return null;
  return <Eyebrow number={chapter.number}>{t.nav[chapter.topic]}</Eyebrow>;
}
