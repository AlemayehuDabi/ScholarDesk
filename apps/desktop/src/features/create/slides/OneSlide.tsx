import type { Document } from "@/lib/document";
import { useDrawnSlides } from "./drawing";
import { SlideFrame } from "./SlideFrame";
import "./slides.css";

/** One slide of a deck (or of an older version of it) as it is exported, only to look at. */
export function OneSlide({ doc, index, label, sheet }: { doc: Document | null; index: number; label: string; /** Shown until it is drawn. */ sheet?: { background: string; color: string } }) {
  const drawn = useDrawnSlides(doc, doc?.sections ?? [], index, true), slide = drawn.slide(index);
  return (
    <div role="img" aria-label={label} aria-busy={!slide} className="relative aspect-video w-full overflow-hidden rounded-[3px] [container-type:inline-size]" style={sheet}>
      {slide && doc ? <SlideFrame html={slide.html} css={drawn.css} rtl={drawn.rtl} docId={doc.id} /> : <span className="sd-lines" aria-hidden><i style={{ width: "72%" }} /><i style={{ width: "58%" }} /><i style={{ width: "64%" }} /></span>}
    </div>
  );
}
