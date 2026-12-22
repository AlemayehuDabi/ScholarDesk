import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, MoreHorizontal, Presentation, Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDocuments, useTemplates, type DocSummary } from "./hooks";
import { MiniPage, MiniSlide, PAGE_FOR_KIND, PALETTES } from "./minis";
import type { ThemeInfo } from "./ThemeThumb";

export type WorkKind = "presentation" | "document";
const KINDS: WorkKind[] = ["presentation", "document"];
const GAP = 22; // px between cards on the rail; matches .sd-rail

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Create: pick what to make (a carousel of the two kinds), or open something already made. */
export function CreatePage() {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  const documents = useDocuments();
  const templates = useTemplates();
  const themes = useQuery({ queryKey: ["themes"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/themes")) as unknown as ThemeInfo[] });
  const open = (k: WorkKind) => navigate(`/create/new/${k}`);
  const themeCount = (themes.data ?? []).filter((x) => x.kinds.length === 0 || x.kinds.includes("slides")).length;
  const templateCount = (templates.data ?? []).filter((x) => x.kind !== "slides").length;
  const docs = [...(documents.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  return (
    <div className="mx-auto max-w-[1340px] px-9 pb-24 pt-10">
      <header className="mb-[30px]">
        <h1 className="title-serif text-[44px] font-normal leading-[1.05] tracking-[-0.015em]">{t("hub.title")}</h1>
        <p className="mt-2.5 max-w-[52ch] text-[15px] leading-normal text-muted">{t("hub.subtitle")}</p>
      </header>

      <Carousel onOpen={open} meta={{ presentation: themeCount ? t("export.themesCount", { count: themeCount }) : "", document: templateCount ? t("hub.templatesCount", { count: templateCount }) : "" }} />

      <section aria-labelledby="your-docs" className="mt-[52px]">
        <div className="mb-[18px] flex items-baseline gap-3.5">
          <h2 id="your-docs" className="title-serif text-[28px] font-normal tracking-[-0.01em]">{t("gallery.yourDocs")}</h2>
          <span className="text-[13px] text-muted">{t("hub.savedHere")}</span>
        </div>
        {documents.data?.length === 0 && <p className="text-sm text-muted">{t("hub.noDocs")}</p>}
        {docs.length > 0 && <ul className="sd-mine-grid">{docs.map((d) => <li key={d.id}><DocCard d={d} /></li>)}</ul>}
      </section>
    </div>
  );
}

/** Two big cards that slide one way, one at a time. The brass fill in the current dot is the timer; pointing at
 *  the carousel or focusing inside it pauses both. Keyboard users reach both cards: focusing one brings it in. */
function Carousel({ onOpen, meta }: { onOpen: (k: WorkKind) => void; meta: Record<WorkKind, string> }) {
  const { t } = useTranslation("create");
  const N = KINDS.length;
  const [i, setI] = useState(0);
  const [animate, setAnimate] = useState(true);
  const [paused, setPaused] = useState(false);
  const reduced = useRef(reducedMotion()).current;
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";

  // After passing the originals the rail is on the copies: jump back without animating, which nobody can see.
  useEffect(() => {
    if (animate) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setAnimate(true)));
    return () => cancelAnimationFrame(id);
  }, [animate]);
  const settle = () => { if (i >= N) { setAnimate(false); setI(i - N); } };
  const current = i % N;

  const cards = [...KINDS, ...KINDS];
  return (
    <div
      className={cn("sd-carousel", paused && "paused")} role="region" aria-roledescription="carousel" aria-label={t("hub.carousel")}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false); }}
    >
      <div className="sd-viewport">
        <div
          className="sd-rail" onTransitionEnd={(e) => { if (e.target === e.currentTarget) settle(); }}
          style={{ transform: `translateX(calc(${rtl ? 1 : -1} * ${i} * (100% + ${GAP}px)))`, transition: animate ? undefined : "none" }}
        >
          {cards.map((k, n) => {
            const copy = n >= N;
            return (
              <FormatCard key={`${k}-${n}`} kind={k} pos={n % N} total={N} copy={copy} meta={meta[k]} onOpen={() => onOpen(k)}
                onFocusCard={() => { if (!copy && current !== n % N) { setAnimate(true); setI(n % N); } }} />
            );
          })}
        </div>
      </div>
      <div className="sd-dots" aria-hidden onAnimationEnd={() => { if (!reduced) { setAnimate(true); setI((x) => x + 1); } }}>
        {KINDS.map((k, n) => <i key={k} className={cn(n === current && "on")}><b /></i>)}
      </div>
    </div>
  );
}

const ICON: Record<WorkKind, LucideIcon> = { presentation: Presentation, document: FileText };

function FormatCard({ kind, pos, total, copy, meta, onOpen, onFocusCard }: { kind: WorkKind; pos: number; total: number; copy: boolean; meta: string; onOpen: () => void; onFocusCard: () => void }) {
  const { t } = useTranslation("create");
  const Icon = ICON[kind];
  const name = t(`kinds.${kind}`);
  return (
    <section
      className="sd-fmt" onClick={onOpen} onFocus={onFocusCard}
      aria-roledescription="slide" aria-label={t("hub.slideLabel", { name, n: pos + 1, total })}
      aria-hidden={copy || undefined} ref={(el) => { el?.toggleAttribute("inert", copy); }}
    >
      <div className="sd-fbody">
        <h2>{name}</h2>
        <p>{t(`hub.${kind}.body`)}</p>
        <div className="sd-frow">
          <button type="button" className="sd-cta" onClick={(e) => { e.stopPropagation(); onOpen(); }}><Icon aria-hidden />{t(`hub.${kind}.cta`)}</button>
          {meta && <span className="sd-fmeta">{meta}</span>}
        </div>
      </div>
      {kind === "presentation" ? <SlidePile /> : <PagePile />}
    </section>
  );
}

function SlidePile() {
  const { t } = useTranslation("create");
  return (
    <div className="sd-stack" aria-hidden>
      <MiniSlide p={PALETTES.modern} s={{ t: "bullets", title: t("hub.sample.howTitle"), items: [t("hub.sample.how1"), t("hub.sample.how2"), t("hub.sample.how3")] }} />
      <MiniSlide p={PALETTES.editorial} s={{ t: "big", title: t("hub.sample.numberTitle"), big: "3/4", cap: t("hub.sample.numberCap") }} />
      <MiniSlide p={PALETTES.boldPitch} s={{ t: "title", title: t("hub.sample.pitchTitle"), sub: t("hub.sample.pitchSub") }} />
      <MiniSlide p={PALETTES.obsidian} s={{ t: "title", title: t("hub.sample.lessonTitle"), sub: t("hub.sample.lessonSub") }} />
    </div>
  );
}

function PagePile() {
  const { t } = useTranslation("create");
  const label = (id: string, fallback: string) => t(`templates.${id}.label`, { defaultValue: fallback });
  return (
    <div className="sd-stack docs" aria-hidden>
      <MiniPage v="letter" title={label("cover_letter", "Cover letter")} />
      <MiniPage v="cv" title={label("cv", "CV")} />
      <MiniPage v="lab" title={label("lab_report", "Lab report")} />
      <MiniPage v="report" title={t("hub.sample.reportTitle")} />
    </div>
  );
}

/** One of the user's documents: a drawn thumbnail in its shape, the title, what it is and when it changed. */
function DocCard({ d }: { d: DocSummary }) {
  const { t, i18n } = useTranslation("create");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [menu]);
  const remove = async () => {
    setMenu(false);
    if (!window.confirm(t("gallery.confirmDelete", { title: d.title }))) return;
    await (await api()).DELETE("/api/v1/documents/{doc_id}", { params: { path: { doc_id: d.id } } });
    void qc.invalidateQueries({ queryKey: ["documents"] });
  };
  const date = new Date(d.updated_at);
  const when = Number.isNaN(date.getTime()) ? d.updated_at.slice(0, 10) : new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(date);
  const slides = d.kind === "slides";
  return (
    <article className="flex flex-col gap-3">
      <button type="button" className="sd-md-open block rounded-[14px] text-start" onClick={() => navigate(`/create/${d.id}`)} aria-label={d.title}>
        <span className="sd-md-th">
          {slides ? <MiniSlide p={PALETTES.obsidian} s={{ t: "title", title: d.title }} /> : <MiniPage v={PAGE_FOR_KIND[d.kind] ?? "report"} title={d.title} />}
        </span>
      </button>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <b className="block truncate text-[14.5px] font-semibold leading-tight" dir="auto">{d.title}</b>
          <span className="text-[12.5px] text-muted">{t("hub.edited", { kind: t(`docKind.${d.kind}`), date: when })}</span>
        </div>
        <div className="relative" ref={menuRef}>
          <button type="button" aria-label={t("hub.more", { title: d.title })} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}
            className="-mt-1 grid size-[30px] place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text">
            <MoreHorizontal className="size-4" aria-hidden />
          </button>
          {menu && (
            <div role="menu" className="sd-rise absolute end-0 top-[calc(100%+4px)] z-30 min-w-[180px] rounded-xl bg-surface p-1.5 shadow-float">
              <button type="button" role="menuitem" onClick={() => { setMenu(false); navigate(`/create/${d.id}`); }} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-surface-2">
                {slides ? <Presentation className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}{t("gallery.open")}
              </button>
              <button type="button" role="menuitem" onClick={() => void remove()} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm text-danger hover:bg-danger-wash">
                <Trash2 className="size-4" aria-hidden />{t("gallery.delete")}
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
