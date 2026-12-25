import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fetchDocument, type DocSummary } from "./hooks";
import { MiniPage, MiniSlide, PALETTES } from "./minis";
import { PageFrame } from "./pages/PageFrame";
import { toSheet } from "./pages/sheet";
import { loadFonts } from "./slides/drawing";
import { SlideFrame } from "./slides/SlideFrame";

/** The first slide as it is exported, or null when the presentation has none yet. */
async function firstSlide(id: string) {
  const first = (await fetchDocument(id)).sections[0]?.id;
  if (!first) return null;
  const drawn = unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/slides", { params: { path: { doc_id: id } }, body: { ids: [first], branch: "main" } }));
  loadFonts(drawn.fonts);
  return drawn;
}
const firstPage = async (id: string) => toSheet(unwrap(await (await api()).GET("/api/v1/documents/{doc_id}/preview", { params: { path: { doc_id: id } }, parseAs: "text" })) as string, { start: true });

/** A piece of work as it looks: its first slide or the top of its first page, lying on the desk. It is asked for when it
 *  comes into view, and again after every change. If it cannot be drawn, a sketch with its title stands in. */
export function WorkPicture({ work }: { work: DocSummary }) {
  const desk = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !desk.current) return;
    const watch = new IntersectionObserver((all) => { if (all.some((x) => x.isIntersecting)) setSeen(true); });
    watch.observe(desk.current);
    return () => watch.disconnect();
  }, [seen]);
  const slides = work.kind === "slides", key = [work.id, work.updated_at], once = { staleTime: Infinity, retry: false };
  const slide = useQuery({ ...once, queryKey: ["first-slide", ...key], enabled: seen && slides, queryFn: () => firstSlide(work.id) });
  const page = useQuery({ ...once, queryKey: ["first-page", ...key], enabled: seen && !slides, queryFn: () => firstPage(work.id) });
  const drawn = slide.data?.slides[0], sketch = slide.isError || (slide.isSuccess && !drawn);
  return (
    <span ref={desk} aria-hidden inert className="block aspect-[16/11] overflow-hidden rounded-[10px] bg-desk ring-border-strong transition-shadow group-hover:ring-1">
      {slides ? (
        <span className={cn("mx-auto mt-[9.5%] block aspect-video w-[86%] overflow-hidden rounded-[4px] shadow-raised [container-type:inline-size]", drawn || sketch ? "bg-surface" : "bg-fill")}>
          {drawn ? <SlideFrame html={drawn.html} css={slide.data!.css} rtl={slide.data!.rtl} docId={work.id} /> : sketch && <MiniSlide p={PALETTES.modern} s={{ t: "title", title: work.title }} />}
        </span>
      ) : (
        <span className="mx-auto mt-[7%] block w-[62%] shadow-raised">
          {page.isError ? <MiniPage v="text" title={work.title} /> : <PageFrame sheet={page.data} />}
        </span>
      )}
    </span>
  );
}
