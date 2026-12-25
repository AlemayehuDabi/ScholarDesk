import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import type { TemplateInfo } from "../hooks";
import { MiniPage } from "../minis";
import { PageFrame } from "./PageFrame";
import { toSheet } from "./sheet";

const EXAMPLE = "lab_report"; // the template with whole pages of sample text, for a theme that is looked at without a template
const USUAL = "academic"; // the look of a document that chose neither

/** The pages of a document that does not exist yet: a template's, or an example's, in its own look or in a theme. Where a
 *  template has no sample text, a section says what it will cover. */
export const useExamplePages = (template: TemplateInfo | null, theme: string | null, keep = false) =>
  useQuery({
    queryKey: ["example-pages", template?.id ?? null, theme], staleTime: Infinity,
    placeholderData: keep ? keepPreviousData : undefined, // the large page changes over when the new one is ready
    queryFn: async () => toSheet(
      unwrap(await (await api()).GET("/api/v1/templates/{template_id}/preview", {
        params: { path: { template_id: template?.id ?? EXAMPLE }, query: { theme_id: theme ?? (template ? undefined : USUAL) } }, parseAs: "text",
      })) as string,
      { covers: template?.sections.map((s) => s.intent) },
    ),
  });

/** The first page, as a small picture to choose by. If it cannot be drawn, a sketch with its name stands in. */
export function ExamplePage({ template, theme, name }: { template: TemplateInfo | null; theme: string | null; name: string }) {
  const page = useExamplePages(template, theme);
  return page.isError ? <span className="block [&>.sd-leaf]:aspect-[3/4]!"><MiniPage v="text" title={name} /></span> : <PageFrame close sheet={page.data} />;
}
