import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "@/components/Dialog";
import { Select } from "@/components/Select";
import { ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { sayHere } from "@/features/create/document/history";
import { useHere } from "@/features/create/document/OutlineList";
import { nameOf } from "@/features/create/document/printed";
import { fetchDocument, useBranches, useVersions } from "@/features/create/hooks";
import { compareDecks, slidePairs, type ComparedSlide, type SlideChange } from "@/features/create/slides/compare";
import { entries, moment } from "@/features/create/slides/history";
import type { ThemeInfo } from "@/features/create/ThemeThumb";
import { cn } from "@/lib/cn";
import { wordCount, type Document, type Section } from "@/lib/document";
import { ChangePairs } from "./ChangePairs";
import { blockLines, linePairs } from "./lines";

const TONES: Record<SlideChange, string> = { added: "text-ok", removed: "text-danger", changed: "text-brass-ink", moved: "text-muted", same: "text-muted" };
const about = (d: Document) => JSON.stringify([d.subtitle, d.authors, d.language, d.settings]);

/** The sections of both versions, in the order of the newer one, that are not the same in both. */
function differences(a: Document, b: Document): ComparedSlide[] {
  const level = (x: ComparedSlide) => x.before >= 0 && x.after >= 0 && a.sections[x.before]!.level !== b.sections[x.after]!.level;
  return compareDecks(a, b).map((x) => (level(x) ? { ...x, what: "changed" as const } : x)).filter((x) => x.what !== "same");
}

/** Two versions of a document, or a version and a branch: the sections that differ, and in each the old lines next to the
 *  new ones. */
export function CompareDialog({ docId, current, numbers, themes, initialFrom, initialTo, onClose }: {
  docId: string; current: number;
  /** The sections as the outline counts them, for the names of the versions. */
  numbers: string[];
  themes: ThemeInfo[];
  initialFrom?: number; initialTo?: string; onClose: () => void;
}) {
  const { t, i18n } = useTranslation("create");
  const versions = useVersions(docId, current), branches = useBranches(docId, current);
  const list = useMemo(() => versions.data ?? [], [versions.data]), groups = useMemo(() => entries(list), [list]);
  // what is compared by default: the document now, with how it was before the last change
  const older = initialFrom ?? groups[1]?.versions[0]?.version ?? current;
  const [picked, setPicked] = useState<{ from?: string; to?: string }>({});
  const from = picked.from ?? `v:${older}`, to = picked.to ?? (initialTo ? `b:${initialTo}` : `v:${current}`);
  const options = useMemo(() => {
    const line = (e: (typeof groups)[number]) => ({ version: e.versions[0]!.version, at: e.versions[0]!.created_at, text: sayHere(e, t, i18n.language, list, numbers).text });
    const lines = groups.map(line);
    for (const spec of [from, to]) { // a single change out of a joined line
      const v = list.find((x) => `v:${x.version}` === spec);
      if (v && !lines.some((x) => x.version === v.version)) lines.push(line({ versions: [v], at: v.change?.at ?? [] }));
    }
    return [
      ...lines.sort((x, y) => y.version - x.version).map((x) => ({ value: `v:${x.version}`, label: x.version === current ? t("history.now") : `${moment(x.at, i18n.language)}: ${x.text}` })),
      ...(branches.data ?? []).map((b) => ({ value: `b:${b.name}`, label: t("compare.branch", { name: b.name }) })),
    ];
  }, [groups, list, branches.data, from, to, current, numbers, t, i18n.language]);
  const load = (spec: string) => ({ queryKey: ["document-version", docId, spec, current], enabled: versions.isFetched, queryFn: () => fetchDocument(docId, spec.startsWith("b:") ? { branch: spec.slice(2) } : { version: Number(spec.slice(2)) }) });
  const a = useQuery(load(from)), b = useQuery(load(to)), was = a.data, now = b.data;
  const failed = (versions.isError && !versions.data) || a.isError || b.isError;

  const differ = useMemo(() => (was && now ? differences(was, now) : []), [was, now]);
  const title = was && now ? linePairs([was.title], [now.title]) : [];
  const themeOf = (d: Document) => t(`export.themes.${d.themeId}`, { defaultValue: themes.find((x) => x.id === d.themeId)?.name ?? d.themeId });
  const facts = was && now ? [
    was.themeId !== now.themeId && t("compare.theme", { from: themeOf(was), to: themeOf(now) }),
    about(was) !== about(now) && t("history.did.settings"),
  ].filter((x): x is string => !!x) : [];
  const page = useRef<HTMLDivElement>(null), { here, go } = useHere(page, differ.map((x) => x.id).join());

  const section = (x: ComparedSlide) => {
    const old = was!.sections[x.before], next = now!.sections[x.after], s = (next ?? old)!, at = (next ? x.after : x.before) + 1;
    const words = (of: Section) => <div dir="auto" className={cn("space-y-1.5 text-[0.875rem] leading-[1.3125rem] [overflow-wrap:anywhere]", !next && "text-muted")}>{of.blocks.flatMap(blockLines).map((l, i) => <p key={i} className="whitespace-pre-wrap">{l}</p>)}</div>;
    const pairs = old && next ? slidePairs(old, next) : null;
    return (
      <section key={x.id} aria-labelledby={`differs-${x.id}`} data-section-title={x.id} className="scroll-mt-5 border-t border-border py-5 first:border-0 first:pt-0">
        <header className="mb-3 flex items-baseline gap-3">
          <h3 id={`differs-${x.id}`} dir="auto" className="title-serif min-w-0 text-[1.0625rem] leading-6 [overflow-wrap:anywhere]">{nameOf(s) || t("refine.untitled")}</h3>
          <span className={cn("shrink-0 text-[0.78125rem]", TONES[x.what])}>{t(`compare.status.${x.what}`)}</span>
        </header>
        {!pairs ? words(s) : (
          <div className="space-y-3">
            {old!.level !== next!.level && <p className="text-[0.84375rem] leading-5">{t("outline.level")}: {t("compare.fromTo", { from: old!.level, to: next!.level })}</p>}
            {x.what === "moved" ? <p className="text-[0.84375rem] leading-5 text-text-2">{t("compare.movedFrom", { from: x.before + 1, to: at })}</p>
              : pairs.text.length + pairs.notes.length > 0 ? <ChangePairs pairs={[...pairs.text, ...pairs.notes]} />
              : old!.level === next!.level && <p className="text-[0.84375rem] leading-5 text-text-2">{t("compare.sameWords")}</p>}
          </div>
        )}
      </section>
    );
  };
  const side = (key: "from" | "to") => (
    <label className="flex min-w-0 items-center gap-2 text-[0.8125rem]"><span className="shrink-0 text-muted">{t(`compare.${key}`)}</span>
      <Select size="sm" aria-label={t(`compare.${key}`)} className="min-w-0 flex-1" value={key === "from" ? from : to} onChange={(v) => setPicked((p) => ({ ...p, [key]: v }))} options={options} /></label>
  );
  const equal = !!was && !!now && !differ.length && !title.length && !facts.length;
  return (
    <Dialog label={t("compare.title")} onClose={onClose} className="sd-rise flex h-[min(640px,100%)] w-[min(980px,100%)] flex-col overflow-hidden rounded-2xl bg-surface shadow-float">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border pe-3 ps-5">
        <h2 className="title-serif shrink-0 text-[1.3125rem] leading-none">{t("compare.title")}</h2>
        <p role="status" className="flex min-w-0 gap-4 truncate text-[0.8125rem] text-muted">
          {failed ? null : !was || !now ? <span>{t("compare.loading")}</span> : <><span>{equal ? t("compare.same") : differ.length ? t("compare.sections", { count: differ.length }) : t("compare.noSections")}</span>{wordCount(was) !== wordCount(now) && <span>{t("compare.words", { before: wordCount(was), after: wordCount(now) })}</span>}</>}
        </p>
        <span className="ms-auto" /><ToolButton icon={X} label={t("export.close")} onClick={onClose} />
      </header>
      <div className="grid shrink-0 grid-cols-2 gap-5 border-b border-border px-5 py-2.5">{side("from")}{side("to")}</div>
      {failed ? (
        <div role="alert" className="grid flex-1 place-items-center p-6 text-center text-[0.875rem]"><div className="space-y-3"><p>{t("compare.error")}</p><Button size="sm" variant="secondary" onClick={() => { void versions.refetch(); void a.refetch(); void b.refetch(); }}>{t("slide.tryAgain")}</Button></div></div>
      ) : equal ? <p className="grid flex-1 place-items-center p-6 text-center text-[0.875rem] text-muted">{t("compare.sameBody")}</p> : (
        <div className="flex min-h-0 flex-1">
          {differ.length > 1 && (
            <ol aria-label={t("compare.differing")} className="w-[210px] shrink-0 space-y-0.5 overflow-y-auto border-e border-border p-2">
              {differ.map((x) => (
                <li key={x.id}><button type="button" aria-current={x.id === here || undefined} onClick={() => go(x.id)} className={cn("grid w-full rounded-tool px-2.5 py-1.5 text-start text-[0.8125rem] leading-[1.125rem]", x.id === here ? "bg-brass-wash" : "hover:bg-fill")}>
                  <span className="line-clamp-2 justify-self-start [overflow-wrap:anywhere]" dir="auto">{nameOf((x.after >= 0 ? now!.sections[x.after] : was!.sections[x.before])!) || t("refine.untitled")}</span>
                  <span className={cn("text-[0.78125rem]", TONES[x.what])}>{t(`compare.status.${x.what}`)}</span>
                </button></li>
              ))}
            </ol>
          )}
          <div ref={page} className="min-w-0 flex-1 overflow-y-auto px-6 py-5">
            <div className="max-w-[680px]">
              {(title.length > 0 || facts.length > 0) && <section aria-label={t("compare.document")} className="mb-5 space-y-3 border-b border-border pb-5 last:mb-0 last:border-0">
                {title.length > 0 && <><h3 className="font-sans text-[0.8125rem] font-semibold">{t("editor.title")}</h3><ChangePairs pairs={title} /></>}
                {facts.map((x) => <p key={x} className="text-[0.84375rem] leading-5">{x}</p>)}
              </section>}
              {differ.map(section)}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
