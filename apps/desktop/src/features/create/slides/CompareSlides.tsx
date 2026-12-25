import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "@/components/Dialog";
import { Select } from "@/components/Select";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { ChangePairs } from "@/features/refine/ChangePairs";
import { cn } from "@/lib/cn";
import type { Document } from "@/lib/document";
import { fetchDocument, useBranches, useVersions } from "../hooks";
import type { ThemeInfo } from "../ThemeThumb";
import { compareDecks, slidePairs, type SlideChange } from "./compare";
import { entries, moment, say } from "./history";
import { OneSlide } from "./OneSlide";

const TONES: Record<SlideChange, string> = { added: "text-ok", removed: "text-danger", changed: "text-brass-ink", moved: "text-muted", same: "text-muted" };

/** Two versions of a deck, slide against slide: the ones that differ on the side, the chosen one large, and under it the
 *  words that changed. */
export function CompareSlides({ docId, current, themes, initialFrom, initialTo, onClose }: { docId: string; current: number; themes: ThemeInfo[]; initialFrom?: number; initialTo?: string; onClose: () => void }) {
  const { t, i18n } = useTranslation("create");
  const versions = useVersions(docId, current), branches = useBranches(docId, current);
  const list = useMemo(() => versions.data ?? [], [versions.data]);
  const groups = useMemo(() => entries(list), [list]);
  // what is compared by default: the deck now, with how it was before the last change
  const older = initialFrom ?? groups[1]?.versions[0]?.version ?? current;
  const [picked, setPicked] = useState<{ from?: string; to?: string }>({});
  const from = picked.from ?? `v:${older}`, to = picked.to ?? (initialTo ? `b:${initialTo}` : `v:${current}`);
  const options = useMemo(() => {
    const lines = groups.map((e) => ({ version: e.versions[0]!.version, at: e.versions[0]!.created_at, text: say(e, t, i18n.language, list).text }));
    for (const spec of [from, to]) { // a single change out of a joined line
      const v = list.find((x) => `v:${x.version}` === spec);
      if (v && !lines.some((x) => x.version === v.version)) lines.push({ version: v.version, at: v.created_at, text: say({ versions: [v], at: v.change?.at ?? [] }, t, i18n.language, list).text });
    }
    return [
      ...lines.sort((x, y) => y.version - x.version).map((x) => ({ value: `v:${x.version}`, label: x.version === current ? t("history.now") : `${moment(x.at, i18n.language)}: ${x.text}` })),
      ...(branches.data ?? []).map((b) => ({ value: `b:${b.name}`, label: t("compare.branch", { name: b.name }) })),
    ];
  }, [groups, list, branches.data, from, to, current, t, i18n.language]);
  const load = (spec: string) => ({ queryKey: ["document-version", docId, spec, current], enabled: versions.isFetched, queryFn: () => fetchDocument(docId, spec.startsWith("b:") ? { branch: spec.slice(2) } : { version: Number(spec.slice(2)) }) });
  const a = useQuery(load(from)), b = useQuery(load(to));
  const failed = (versions.isError && !versions.data) || a.isError || b.isError;

  const all = useMemo(() => (a.data && b.data ? compareDecks(a.data, b.data) : null), [a.data, b.data]);
  const theme = a.data && b.data && a.data.themeId !== b.data.themeId ? [a.data.themeId, b.data.themeId] : null;
  const differ = (all ?? []).filter((x) => x.what !== "same");
  const shown = theme ? all ?? [] : differ; // another theme changes how every slide looks
  const [id, setId] = useState<string | null>(null);
  const at = shown.find((x) => x.id === id) ?? shown.find((x) => x.what !== "same") ?? shown[0];
  const pairs = at && a.data && b.data && at.before >= 0 && at.after >= 0 ? slidePairs(a.data.sections[at.before]!, b.data.sections[at.after]!) : null;
  const nameOf = (x: string) => t(`export.themes.${x}`, { defaultValue: themes.find((y) => y.id === x)?.name ?? x });
  const sheet = (d: Document | undefined) => { const x = themes.find((y) => y.id === d?.themeId)?.slides; return { background: x?.bg ?? "#fff", color: x?.text ?? "#5d6863" }; };
  const titleOf = (x: NonNullable<typeof at>) => (x.after >= 0 ? b.data?.sections[x.after] : a.data?.sections[x.before])?.title.trim() || t("refine.untitled");
  const layouts = at && pairs ? [a.data!.sections[at.before]!.layout, b.data!.sections[at.after]!.layout] : null;

  const side = (key: "from" | "to", doc: Document | undefined, index: number) => (
    <div className="min-w-0">
      <label className="mb-2 flex items-center gap-2 text-[0.8125rem]"><span className="shrink-0 text-muted">{t(`compare.${key}`)}</span>
        <Select size="sm" aria-label={t(`compare.${key}`)} className="min-w-0 flex-1" value={key === "from" ? from : to} onChange={(v) => setPicked((p) => ({ ...p, [key]: v }))} options={options} /></label>
      <div className="rounded-[3px] shadow-raised ring-1 ring-border">
        {doc && at && index < 0 ? <div className="grid aspect-video place-items-center rounded-[3px] bg-desk px-4 text-center text-[0.8125rem] text-muted">{t(key === "from" ? "compare.notYet" : "compare.gone")}</div>
          : <OneSlide doc={at ? doc ?? null : null} index={index} label={`${t(`compare.${key}`)}: ${t("editor.slide", { n: index + 1 })}`} sheet={sheet(doc)} />}
      </div>
      {doc && at && index >= 0 && <p className="mt-1.5 text-[0.78125rem] text-muted">{t("editor.slideOf", { n: index + 1, total: doc.sections.length })}</p>}
    </div>
  );
  return (
    <Dialog label={t("compare.title")} onClose={onClose} className="sd-rise flex h-[min(780px,100%)] w-[min(1160px,100%)] flex-col overflow-hidden rounded-2xl bg-surface shadow-float">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border pe-3 ps-5">
        <h2 className="title-serif text-[1.3125rem] leading-none">{t("compare.title")}</h2>
        <p role="status" className="flex min-w-0 gap-4 truncate text-[0.8125rem] text-muted">{!all && !failed && <span>{t("compare.loading")}</span>}{all && !failed && (differ.length > 0 || !theme) && <span>{differ.length ? t("compare.differ", { count: differ.length }) : t("compare.same")}</span>}{theme && <span>{t("compare.theme", { from: nameOf(theme[0]!), to: nameOf(theme[1]!) })}</span>}</p>
        <span className="ms-auto" /><ToolButton icon={X} label={t("export.close")} onClick={onClose} />
      </header>
      {failed ? (
        <div role="alert" className="grid flex-1 place-items-center p-6 text-center text-[0.875rem]"><div className="space-y-3"><p>{t("compare.error")}</p><Button size="sm" variant="secondary" onClick={() => { void versions.refetch(); void a.refetch(); void b.refetch(); }}>{t("slide.tryAgain")}</Button></div></div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {shown.length > 0 && (
            <ol aria-label={t("compare.slides")} className="w-[210px] shrink-0 space-y-0.5 overflow-y-auto border-e border-border p-2 max-[1000px]:w-[160px]">
              {shown.map((x) => (
                <li key={x.id}><button type="button" aria-current={x.id === at?.id} onClick={() => setId(x.id)} className={cn("grid w-full grid-cols-[20px_minmax(0,1fr)] gap-x-2 rounded-tool px-2 py-1.5 text-start text-[0.8125rem] leading-[1.125rem]", x.id === at?.id ? "bg-brass-wash" : "hover:bg-fill")}>
                  <span aria-hidden className="text-end tabular-nums text-muted">{(x.after >= 0 ? x.after : x.before) + 1}</span><span className="line-clamp-2" dir="auto">{titleOf(x)}</span>
                  {x.what !== "same" && <span className={cn("col-start-2 text-[0.75rem]", TONES[x.what])}>{t(`compare.status.${x.what}`)}</span>}
                </button></li>
              ))}
            </ol>
          )}
          <div className="min-w-0 flex-1 overflow-y-auto p-5">
            <div className="grid grid-cols-2 gap-5">{side("from", a.data, at?.before ?? 0)}{side("to", b.data, at?.after ?? 0)}</div>
            {pairs && (
              <div className="mt-5 max-w-[760px] space-y-5">
                {layouts && layouts[0] !== layouts[1] && <p className="text-[0.84375rem]"><span className="text-muted">{t("editor.layout")}: </span>{t("compare.fromTo", { from: t(`layouts.${layouts[0] ?? "title_bullets"}`), to: t(`layouts.${layouts[1] ?? "title_bullets"}`) })}</p>}
                {pairs.text.length > 0 && <section><h3 className="mb-2 font-sans text-[0.8125rem] font-semibold">{t("compare.text")}</h3><ChangePairs pairs={pairs.text} /></section>}
                {pairs.notes.length > 0 && <section><h3 className="mb-2 font-sans text-[0.8125rem] font-semibold">{t("editor.notes")}</h3><ChangePairs pairs={pairs.notes} /></section>}
              </div>
            )}
            {all && shown.length === 0 && <p className="mt-6 text-center text-[0.875rem] text-muted">{t("compare.sameBody")}</p>}
          </div>
        </div>
      )}
    </Dialog>
  );
}
