import { Eye, X } from "lucide-react";
import { memo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "@/components/Dialog";
import { Segmented, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { TemplateCollection, TemplateInfo } from "../hooks";
import type { ThemeInfo } from "../ThemeThumb";
import { ExampleSlide, ExampleThumb, useExample, type Example } from "./examples";

interface Tile { id: string; name: string; hint?: string; art: ReactNode }
interface Group { key: string; name?: string; hint?: string; tiles: Tile[] }

/** Pictures to choose one of. One Tab stop; the arrow keys move through the rows and choose. */
function Tiles({ label, groups, value, onPick }: { label: string; groups: Group[]; value: string; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const keys = (e: KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[role=radio]") ?? [])], at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const rtl = document.documentElement.dir === "rtl", from = all[at]!.getBoundingClientRect();
    /** The nearest tile in the next row up or down. */
    const row = (by: 1 | -1) => {
      const far = all.map((el, i) => ({ i, r: el.getBoundingClientRect() })).filter((x) => (x.r.top - from.top) * by > 4);
      return far.length ? far.reduce((a, b) => { const d = (x: typeof a) => Math.abs(x.r.top - from.top) * 10 + Math.abs(x.r.left - from.left); return d(b) < d(a) ? b : a; }).i : at;
    };
    const to = { ArrowRight: at + (rtl ? -1 : 1), ArrowLeft: at + (rtl ? 1 : -1), ArrowDown: row(1), ArrowUp: row(-1), Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = all[Math.max(0, Math.min(all.length - 1, to))]!;
    if (next !== e.target) { next.focus(); onPick(next.dataset.id ?? ""); }
  };
  const chosen = groups.some((g) => g.tiles.some((x) => x.id === value)) ? value : groups[0]?.tiles[0]?.id;
  return (
    <div ref={box} role="radiogroup" aria-label={label} onKeyDown={keys} className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-x-3 gap-y-3">
      {groups.map((g) => [
        g.name && <p key={g.key} aria-hidden className="col-span-full flex items-baseline gap-2 text-[0.78125rem] leading-[1.125rem] text-muted [&:not(:first-child)]:mt-2"><b className="font-semibold text-text">{g.name}</b><span className="min-w-0 truncate">{g.hint}</span></p>,
        ...g.tiles.map((x) => {
          const on = x.id === value;
          return (
            <button key={x.id} type="button" role="radio" data-id={x.id} aria-checked={on} aria-label={x.name} title={x.hint} tabIndex={x.id === chosen ? 0 : -1} onClick={() => onPick(x.id)} className="group/tile block min-w-0 self-start rounded-[6px] text-start">
              <span className={cn("block rounded-[4px] outline-offset-2 ring-1 ring-border-strong", on ? "outline outline-2 outline-brass" : "group-hover/tile:ring-muted")}>{x.art}</span>
              <span className={cn("mt-1.5 line-clamp-2 text-[0.78125rem] leading-[1.0625rem]", on ? "font-semibold text-text" : "text-text-2")}>{x.name}</span>
            </button>
          );
        }),
      ])}
    </div>
  );
}

const Failed = ({ children, onRetry }: { children: ReactNode; onRetry: () => void }) => {
  const { t } = useTranslation("create");
  return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[10px] bg-surface p-4 text-[0.84375rem] leading-5"><span className="min-w-0 flex-1 basis-48">{children}</span><Button size="sm" variant="secondary" onClick={onRetry}>{t("slide.tryAgain")}</Button></div>;
};

/** All the slides of the chosen look, large enough to read. */
function AllSlides({ name, from, onClose }: { name: string; from: Example; onClose: () => void }) {
  const { t } = useTranslation("create");
  return (
    <Dialog label={name} onClose={onClose} className="flex max-h-[calc(100vh-32px)] w-[min(1080px,calc(100vw-32px))] flex-col overflow-hidden rounded-[14px] bg-desk shadow-float">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface pe-3 ps-5"><h2 className="title-serif min-w-0 truncate text-[1.25rem]">{name}</h2><span className="ms-auto" /><ToolButton icon={X} label={t("export.close")} keys="Escape" onClick={onClose} /></div>
      <ol className="grid min-h-0 grid-cols-2 gap-4 overflow-y-auto p-5">{from.slides.map((s, i) => <li key={s.id} role="img" aria-label={t("editor.slide", { n: i + 1 })}><ExampleSlide from={from} index={i} className="shadow-raised" /></li>)}</ol>
    </Dialog>
  );
}

const ORDER: TemplateCollection[] = ["core", "studio", "classic"];

/** How the deck will look: a template (structure and look) and a theme, chosen from real slides. With `preview` the
 *  first six slides stand above the choices. */
export const LookPicker = memo(function LookPicker({ templates, themes, loading, failed, onRetry, template, theme, onTemplate, onTheme, preview }: {
  templates: TemplateInfo[]; themes: ThemeInfo[]; loading: boolean; failed: boolean; onRetry: () => void;
  template: TemplateInfo | null; /** Chosen on its own, or null for the template's or the usual one. */ theme: string | null;
  onTemplate: (t: TemplateInfo | null) => void; onTheme: (id: string | null) => void;
  preview: boolean;
}) {
  const { t } = useTranslation("create");
  const [tab, setTab] = useState<"templates" | "themes">("templates");
  const [all, setAll] = useState(false);
  const example = useExample(template?.id ?? null, theme), from = example.data;
  const label = (x: TemplateInfo) => t(`templates.${x.id}.label`, { defaultValue: x.label });
  const name = template ? label(template) : t("setup.example");
  const own = template?.theme ?? null, active = theme ?? own ?? (example.isPlaceholderData ? null : from?.theme_id) ?? "";

  const templateGroups: Group[] = ORDER.flatMap((c) => {
    const list = templates.filter((x) => (x.collection ?? "classic") === c);
    return list.length ? [{ key: c, name: t(`gallery.collections.${c}`), hint: t(`gallery.collectionsHelp.${c}`), tiles: list.map((x) => ({ id: x.id, name: label(x), hint: t(`templates.${x.id}.description`, { defaultValue: x.description }), art: <ExampleThumb template={x.id} theme={null} /> })) }] : [];
  });
  const none: Group = { key: "none", tiles: [{ id: "", name: t("setup.noTemplate"), hint: t("setup.noTemplateHint"), art: <span className="block aspect-video rounded-[4px] border-[1.5px] border-dashed border-border-strong" /> }] };
  // "No template" stands first in the first group, not in a row of its own
  const groups = templateGroups.length ? templateGroups.map((g, i) => (i ? g : { ...g, tiles: [...none.tiles, ...g.tiles] })) : [none];
  const slideThemes = themes.filter((x) => x.kinds.length === 0 || x.kinds.includes("slides") || x.id === active);

  const choices = failed ? <Failed onRetry={onRetry}>{t("setup.looksFailed")}</Failed>
    : loading ? <div aria-hidden className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-3">{Array.from({ length: 5 }, (_, i) => <i key={i} className="block aspect-video rounded-[4px] bg-fill" />)}</div>
    : tab === "templates" ? <Tiles label={t("setup.templates")} groups={groups} value={template?.id ?? ""} onPick={(id) => onTemplate(templates.find((x) => x.id === id) ?? null)} />
    : <Tiles label={t("export.theme")} value={active} onPick={(id) => onTheme(id === own ? null : id)}
        groups={[{ key: "themes", tiles: slideThemes.map((x) => ({ id: x.id, name: t(`export.themes.${x.id}`, { defaultValue: x.name }), hint: x.description, art: <ExampleThumb template={template?.id ?? null} theme={x.id} /> })) }]} />;

  return (
    <section aria-label={t("studio.design")} className={cn("flex flex-col", preview && "min-h-0 min-w-0 flex-1 bg-desk")}>
      <div className={cn("flex shrink-0 items-center gap-3", preview ? "px-7 pb-3 pt-5" : "pb-3")}>
        <Segmented label={t("setup.look")} value={tab} onChange={setTab} options={[{ value: "templates", label: t("setup.templates") }, { value: "themes", label: t("setup.themes") }]} />
        {preview && <span className="ms-auto min-w-0 truncate text-[0.8125rem] text-muted">{name}</span>}
        <ToolButton icon={Eye} label={preview ? t("setup.seeAll") : t("setup.preview")} showLabel disabled={!from} className={cn(!preview && "ms-auto")} onClick={() => setAll(true)} />
      </div>
      {preview ? (
        <div className="flex min-h-0 flex-1 flex-col [container-type:size]">
          <div className="shrink-0 px-7 pb-4">
            {example.isError && !from ? <Failed onRetry={() => void example.refetch()}>{t("setup.previewFailed")}</Failed> : (
              <div role="img" aria-label={t("gallery.previewOf", { name })} aria-busy={!from || example.isPlaceholderData}
                className={cn("mx-auto grid w-[min(100%,calc(62cqh*16/9))] grid-cols-3 gap-2.5 transition-opacity", example.isPlaceholderData && "opacity-60")}>
                {Array.from({ length: from ? Math.min(6, from.slides.length) : 6 }, (_, i) => <ExampleSlide key={i} from={from} index={i} className={cn("shadow-raised", i === 0 && "col-span-2 row-span-2")} />)}
              </div>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-border px-7 pb-7 pt-4">{choices}</div>
        </div>
      ) : choices}
      {all && from && <AllSlides name={name} from={from} onClose={() => setAll(false)} />}
    </section>
  );
});
