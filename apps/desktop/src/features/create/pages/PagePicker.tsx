import { useQueryClient } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Failed, Window } from "@/components/page";
import { Segmented, ToolButton } from "@/components/tools";
import { cn } from "@/lib/cn";
import type { TemplateInfo } from "../hooks";
import type { ThemeInfo } from "../ThemeThumb";
import { ExamplePage, useExamplePages } from "./examples";
import { PageFrame } from "./PageFrame";
import { titled, type Sheet } from "./sheet";

interface Tile { id: string; name: string; hint?: string; art: ReactNode }
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(112px,50%-8px),1fr))] gap-4"; // two in a row at least

/** Pages to choose one of. One Tab stop; the arrow keys move through the rows and choose. */
function Tiles({ label, tiles, value, onPick }: { label: string; tiles: Tile[]; value: string; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const keys = (e: KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[role=radio]") ?? [])], at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const rtl = document.documentElement.dir === "rtl", last = all.length - 1, top = all[0]!.offsetTop, across = all.filter((el) => el.offsetTop === top).length;
    const down = at < last - (last % across) ? Math.min(last, at + across) : at; // the last row may be short
    const to = { ArrowRight: at + (rtl ? -1 : 1), ArrowLeft: at + (rtl ? 1 : -1), ArrowDown: down, ArrowUp: at - across, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = all[to];
    if (next && next !== e.target) { next.focus(); onPick(next.dataset.id ?? ""); }
  };
  const chosen = tiles.some((x) => x.id === value) ? value : tiles[0]?.id;
  return (
    <div ref={box} role="radiogroup" aria-label={label} onKeyDown={keys} className={GRID}>
      {tiles.map((x) => {
        const on = x.id === value;
        return (
          <button key={x.id} type="button" role="radio" data-id={x.id} aria-checked={on} aria-label={x.name} title={x.hint} tabIndex={x.id === chosen ? 0 : -1} onClick={() => onPick(x.id)} className="group/tile block min-w-0 self-start rounded-[4px] text-start">
            <span className={cn("block outline-offset-2 ring-1 ring-border-strong", on ? "outline outline-2 outline-brass" : "group-hover/tile:ring-muted")}>{x.art}</span>
            <span className={cn("mt-1.5 line-clamp-2 text-[0.78125rem] leading-[1.0625rem]", on ? "font-semibold text-text" : "text-text-2")}>{x.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Every page of the chosen look, large enough to read. */
function AllPages({ name, sheet, onClose }: { name: string; sheet: Sheet; onClose: () => void }) {
  const { t } = useTranslation("create");
  const [count, setCount] = useState(1);
  return (
    <Window title={name} onClose={onClose} width={`min(${count > 1 ? 1120 : 680}px,100%)`} className="bg-desk p-0">
      {/* the keyboard starts on the pages, so the arrow keys scroll them */}
      <div tabIndex={0} data-autofocus className={cn("grid gap-5 p-5 outline-offset-[-3px]", count > 1 && "grid-cols-2")}>
        {Array.from({ length: count }, (_, i) => <div key={i} role="img" aria-label={t("setup.page", { n: i + 1 })}><PageFrame sheet={sheet} page={i} onPages={i ? undefined : setCount} className="shadow-raised" /></div>)}
      </div>
    </Window>
  );
}

/** How the document will look: a template (structure and look) and a theme, chosen from real pages. With `preview` the
 *  first page of the choice stands beside the choices, under the title that was typed. */
export const PagePicker = memo(function PagePicker({ templates, themes, loading, failed, onRetry, title, template, theme, onTemplate, onTheme, preview }: {
  templates: TemplateInfo[]; themes: ThemeInfo[]; loading: boolean; failed: boolean; onRetry: () => void; title: string;
  template: TemplateInfo | null; /** Chosen on its own, or null for the template's or the usual one. */ theme: string | null;
  onTemplate: (t: TemplateInfo | null) => void; onTheme: (id: string | null) => void;
  preview: boolean;
}) {
  const { t, i18n } = useTranslation("create");
  const [tab, setTab] = useState<"templates" | "themes">("templates");
  const [all, setAll] = useState(false);
  /** The choices have their own scrollbar beside the large page: they open where the chosen one is. */
  const show = useCallback((el: HTMLDivElement | null) => { el?.querySelector("[aria-checked=true]")?.scrollIntoView?.({ block: "center" }); }, []);
  const qc = useQueryClient(), example = useExamplePages(template, theme, true), named = template ? title.trim() : "";
  const sheet = useMemo(() => (example.data && named ? titled(example.data, named) : example.data), [example.data, named]);
  const label = (x: TemplateInfo) => t(`templates.${x.id}.label`, { defaultValue: x.label });
  const name = template ? label(template) : t("setup.exampleDoc");
  const own = template?.theme ?? "academic", active = theme ?? own;
  const redraw = () => void qc.refetchQueries({ queryKey: ["example-pages"], predicate: (q) => q.state.status === "error" });
  const broken = example.isError && !sheet, undrawn = broken && !failed && <Failed onRetry={redraw}>{t("setup.previewFailed")}</Failed>; // one failure is said once
  const kind = template?.kind ?? "report";

  const templateTiles: Tile[] = [
    { id: "", name: t("setup.noTemplate"), hint: t("setup.noTemplateHint"), art: <span className="block aspect-[3/4] border-[1.5px] border-dashed border-border-strong" /> },
    ...templates.map((x) => ({ id: x.id, name: label(x), hint: t(`templates.${x.id}.description`, { defaultValue: x.description }), art: <ExamplePage template={x} theme={null} name={label(x)} /> })).sort((a, b) => a.name.localeCompare(b.name, i18n.language)),
  ];
  // the themes made for this kind of document first
  const suits = (x: ThemeInfo) => Number(x.id === active || x.kinds.length === 0 || x.kinds.includes(kind));
  const themeTiles: Tile[] = themes.filter((x) => x.kinds.length === 0 || x.kinds.some((k) => k !== "slides") || x.id === active).sort((a, b) => suits(b) - suits(a))
    .map((x) => ({ id: x.id, name: t(`export.themes.${x.id}`, { defaultValue: x.name }), hint: x.description, art: <ExamplePage template={template} theme={x.id} name={name} /> }));

  const choices = failed ? <Failed onRetry={() => { onRetry(); redraw(); }}>{t("setup.looksFailed")}</Failed>
    : loading ? <div aria-hidden className={GRID}>{Array.from({ length: 5 }, (_, i) => <i key={i} className="block aspect-[3/4] bg-fill" />)}</div>
    : tab === "templates" ? <Tiles label={t("setup.templates")} tiles={templateTiles} value={template?.id ?? ""} onPick={(id) => onTemplate(templates.find((x) => x.id === id) ?? null)} />
    : <Tiles label={t("export.theme")} tiles={themeTiles} value={active} onPick={(id) => onTheme(id === own ? null : id)} />;

  return (
    <section aria-label={t("studio.design")} className={cn("flex flex-col", preview && "min-h-0 min-w-0 flex-1 bg-desk")}>
      <div className={cn("flex shrink-0 items-center gap-3", preview ? "px-7 pb-3 pt-5" : "pb-3")}>
        <Segmented label={t("setup.look")} value={tab} onChange={setTab} options={[{ value: "templates", label: t("setup.templates") }, { value: "themes", label: t("setup.themes") }]} />
        {preview && <span className="ms-auto min-w-0 truncate text-[0.8125rem] text-text-2">{name}</span>}
        <ToolButton icon={Eye} label={preview ? t("setup.seeAllPages") : t("setup.previewPages")} showLabel disabled={!sheet} className={cn(!preview && "ms-auto")} onClick={() => setAll(true)} />
      </div>
      {preview ? (
        <div className="flex min-h-0 flex-1 [container-type:size]">
          <div key={tab} ref={show} className="min-w-0 flex-1 overflow-y-auto px-7 pb-7 pt-1">{choices}</div>
          <div className="w-[min(56cqw,calc((100cqh-32px)*210/297))] shrink-0 pe-7 pt-1">
            {broken ? undrawn : (
              <div role="img" aria-label={t("gallery.previewOf", { name })} aria-busy={!sheet || example.isPlaceholderData} className={cn("transition-opacity", example.isPlaceholderData && "opacity-60")}><PageFrame sheet={sheet} className="shadow-raised" /></div>
            )}
          </div>
        </div>
      ) : <>{undrawn && <div className="mb-3">{undrawn}</div>}{choices}</>}
      {all && sheet && <AllPages name={name} sheet={sheet} onClose={() => setAll(false)} />}
    </section>
  );
});
