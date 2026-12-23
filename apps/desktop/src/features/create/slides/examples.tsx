import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { loadFonts } from "./drawing";
import { SlideFrame } from "./SlideFrame";
import "./slides.css";

/** Slides of a deck that does not exist yet: a template's, or an example deck's, in its own look or in a theme. */
export const useExample = (template: string | null, theme: string | null, first?: number) =>
  useQuery({
    queryKey: ["example-slides", template, theme, first ?? null], staleTime: Infinity,
    placeholderData: first ? undefined : keepPreviousData, // the large preview changes over when the new one is ready
    queryFn: async () => {
      const d = unwrap(await (await api()).GET("/api/v1/example-slides", { params: { query: { template_id: template, theme_id: theme, first } } }));
      loadFonts(d.fonts);
      return d;
    },
  });
export type Example = NonNullable<ReturnType<typeof useExample>["data"]>;

/** One of them, at any width. */
export const ExampleSlide = ({ from, index, className }: { from: Example | undefined; index: number; className?: string }) => {
  const s = from?.slides[index];
  return (
    <span className={cn("relative block aspect-video overflow-hidden rounded-[4px] bg-fill [container-type:inline-size]", className)}>
      {from && s ? <SlideFrame html={s.html} css={from.css} rtl={from.rtl} docId="" className="pointer-events-none" /> : null}
    </span>
  );
};

/** The first slide, as a small picture to choose by. */
export function ExampleThumb({ template, theme }: { template: string | null; theme: string | null }) {
  return <ExampleSlide from={useExample(template, theme, 1).data} index={0} />;
}
