import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { fetchHtml } from "@/lib/assets";
import { cn } from "@/lib/cn";

/** A template's real first slide, rendered by the backend with its sample content and pictures (D-024). The HTML
 *  is static and shown in a sandboxed frame with no scripts, so it cannot reach the app. */
export function TemplatePreview({ id, title, className }: { id: string; title: string; className?: string }) {
  const { t } = useTranslation("create");
  const html = useQuery({
    queryKey: ["template-preview", id],
    staleTime: Infinity,
    queryFn: () => fetchHtml(`/api/v1/templates/${encodeURIComponent(id)}/preview?first=1`),
  });
  return (
    <span className={cn("relative block aspect-video w-full overflow-hidden rounded-[7px] border border-border bg-surface-2", className)}>
      {html.data
        ? <iframe title={t("gallery.previewOf", { name: title })} srcDoc={html.data} sandbox="" loading="lazy" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 size-full border-0" />
        : <span className={cn("absolute inset-0", html.isLoading && "animate-pulse bg-surface-2")} aria-hidden />}
    </span>
  );
}
