import { useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { SearchBox } from "@/components/fields";
import { FileGlyph } from "@/components/FileGlyph";
import { Empty, Failed, Loading, Page, PageBar, useConfirm, Working } from "@/components/page";
import { Notice, Tip, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useWidth } from "@/lib/width";
import { isolate } from "@/lib/bidi";
import { NARROW, useUi } from "@/stores/ui";
import { CollectionMenu, Collections, NewCollection } from "./Collections";
import { DocList, type DocActions } from "./DocList";
import { useCollections, useDocs, useRefreshLibrary, useSupported, type Collection, type DocRow } from "./hooks";
import { Results } from "./Results";
import { SearchModel } from "./SearchModel";
import { list, listed, shorten } from "./text";
import { addFiles, forget, letGo, place, readAgain, resume, useWork, type Incoming, type LeftOut } from "./work";

/** The width the page has at the person's text size. The app's menu takes 240px, or 60. */
function useSpace(): number {
  const open = useUi((s) => s.sidebarOpen), scale = useUi((s) => s.textScale), width = useWidth();
  return width / scale - (open && width >= NARROW ? 240 : 60);
}

const sought = (query: string) => (query.trim().length > 1 ? query.trim() : "");
/** What is looked for: a moment after the last letter, and nothing at once when the field is emptied. */
function useSought(): string {
  const [q, setQ] = useState(() => sought(useWork.getState().query));
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    const stop = useWork.subscribe(({ query }, was) => {
      if (query === was.query) return;
      clearTimeout(id);
      if (sought(query)) id = setTimeout(() => setQ(sought(query)), 300); else setQ("");
    });
    return () => { stop(); clearTimeout(id); };
  }, []);
  return q;
}
const search = (query: string) => useWork.setState({ query });

/** The field alone follows the letters, so typing does not draw the rows and collections again. */
const Find = ({ label, hint }: { label: string; hint?: string }) => <SearchBox label={label} placeholder={hint} value={useWork((s) => s.query)} onChange={search} className="w-[clamp(9rem,100vw_-_40rem,20rem)] [&_input]:text-ellipsis" />;

/** The files of a drop. A folder comes as an odd empty file, so the browser is asked what each thing is. */
const dropped = (of: DataTransfer): Incoming[] => {
  const entries = [...(of.items ?? [])].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.()?.isDirectory);
  return [...of.files].map((file, i) => ({ file, folder: !!entries[i] }));
};

/** What did not go in: one sentence for each reason, however many files there were. It stays until it is closed. */
function LeftOuts({ files, reads, onRetry }: { files: LeftOut[]; reads: string; onRetry: (again: LeftOut[]) => void }) {
  const { t, i18n } = useTranslation("library");
  const of = (why: LeftOut["why"]) => files.filter((x) => x.why === why);
  /** "a.pdf, b.pdf, c.pdf and 7 more". */
  const names = (some: LeftOut[]) => { const few = some.length > 4 ? some.slice(0, 3) : some, rest = some.length - few.length; return [...few.map((x) => isolate(shorten(x.name))), ...(rest ? [t("left.more", { n: rest })] : [])]; };
  const out = (some: LeftOut[]) => t("left.out", { names: list(names(some), i18n.language) });
  const close = (gone: LeftOut[]) => useWork.setState((s) => ({ leftOut: s.leftOut.filter((x) => !gone.includes(x)) }));
  const x = (gone: LeftOut[]) => <span className="flex self-start"><ToolButton icon={X} label={t("common:actions.close")} onClick={() => close(gone)} /></span>;
  const kinds = of("kind"), folders = of("folder"), there = of("there"), trouble = of("trouble"), calm = [...kinds, ...folders, ...there], into = there[0]?.into;
  let n = 0; // which of the names a part is
  return (
    <>
      {trouble.length > 0 && (
        <Notice tone="danger" action={<><Button size="sm" variant="secondary" onClick={() => { close(trouble); onRetry(trouble); }}>{t("common:actions.retry")}</Button>{x(trouble)}</>}>
          <span className="[overflow-wrap:anywhere]">{out(trouble)} {trouble[0]!.reason ?? t("left.noAnswer")}</span>
        </Notice>
      )}
      {calm.length > 0 && (
        <Notice action={x(calm)}>
          <span className="block space-y-1 [overflow-wrap:anywhere]">
            {kinds.length > 0 && <span className="block">{out(kinds)} {reads}</span>}
            {folders.length > 0 && <span className="block">{out(folders)} {t("left.folders")}</span>}
            {there.length > 0 && (
              <span className="block">{into ? t("left.thereIn", { name: isolate(into.name) }) : t("left.there")} {listed(names(there), i18n.language).map((p, i) => {
                const id = p.type === "element" ? there[n++]?.docId : undefined, last = p.type === "element" && there.length > 4 && n === 4; // "7 more" leads nowhere
                return id && !last ? <Link key={i} to={`/reader/${id}`} className="underline decoration-brass underline-offset-[3px]">{p.value}</Link> : p.value;
              })}</span>
            )}
          </span>
        </Notice>
      )}
    </>
  );
}

/** The files on their way in. Said only when it takes more than a moment, so one small file does not make the page jump. */
function Adding() {
  const { t } = useTranslation("library");
  const adding = useWork((s) => s.adding), busy = !!adding, [late, setLate] = useState(false);
  useEffect(() => { if (!busy) return; const id = setTimeout(() => setLate(true), 400); return () => { clearTimeout(id); setLate(false); }; }, [busy]);
  if (!adding || !late) return null;
  const { n, of, name } = adding;
  return <Working className="border-b border-border px-(--edge) pb-3 pt-2" label={of > 1 ? t("addingOf", { n, of, name: isolate(shorten(name)) }) : t("adding", { name: isolate(shorten(name)) })} value={(n - 0.5) / of} />;
}

/** The library: what the person has, newest first, by collection. Adding, searching and what goes on in the background
 *  stand around the documents and never push them away. */
export function LibraryPage() {
  const { t } = useTranslation("library");
  const navigate = useNavigate(), qc = useQueryClient(), refresh = useRefreshLibrary(), space = useSpace();
  const room = space >= 740; // for the collections beside the documents: any window at normal text size
  const collection = useWork((s) => s.collection), leftOut = useWork((s) => s.leftOut), q = useSought();
  const all = useDocs(null), collections = useCollections(), supported = useSupported();
  const open = collections.data?.find((c) => c.id === collection) ?? null;
  const here = collections.isSuccess && !open ? null : collection; // it may have been deleted since
  const docs = useDocs(here), rows = docs.data, nothing = all.data?.length === 0;
  const [naming, setNaming] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null); // the document being deleted
  const [trouble, setTrouble] = useState<ReactNode>(null);
  const [ask, asking] = useConfirm();
  const files = useRef<HTMLInputElement>(null), page = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null);

  const searching = !!q && !nothing;
  const go = (id: string | null) => { useWork.setState({ collection: id }); setTrouble(null); };

  // back at the place the list was left at, once its rows are there; another collection or search starts at the top
  const shown = searching ? `?${q}` : (here ?? ""), last = useRef(shown), loaded = !!rows;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !loaded) return;
    if (last.current !== shown) place.top = 0;
    last.current = shown;
    el.scrollTop = place.top;
  }, [shown, loaded]);

  useLayoutEffect(() => resume(refresh), [refresh]); // before the first rows are drawn

  const add = useCallback((some: Incoming[], into: Pick<Collection, "id" | "name"> | null, again?: boolean) => {
    if (some.length === 0) return;
    search(""); // the list is where they appear, at its top
    scroller.current?.scrollTo?.({ top: 0 });
    void addFiles(some, into, supported.data?.extensions, refresh, again);
  }, [refresh, supported.data]);

  const row = (id: string | undefined) => page.current?.querySelector<HTMLElement>(`[data-doc="${id}"]`)?.querySelector<HTMLElement>("a, button");
  const on = useMemo<DocActions>(() => ({
    onAsk: (d) => navigate(`/chat?mode=qa&doc=${d.id}`),
    onRetry: (d) => { setTrouble(null); readAgain(d.id, refresh).catch(() => setTrouble(t("retryFailed", { name: isolate(d.title) }))); },
    onDelete: (d) => void (async () => {
      const full = d.title || d.original_name || "", name = isolate(full);
      if (!(await ask({ title: t("deleteDoc.title", { name: isolate(full) }), body: [d.status === "ready" ? t("deleteDoc.marks") : "", t("deleteDoc.files")].filter(Boolean).join(" "), action: t("deleteDoc.action"), danger: true }))) return;
      setTrouble(null);
      setLeaving(d.id);
      try {
        unwrap(await (await api()).DELETE("/api/v1/library/{doc_id}", { params: { path: { doc_id: d.id } } }));
        const of = qc.getQueryData<DocRow[]>(["library", useWork.getState().collection]) ?? [], at = of.findIndex((x) => x.id === d.id), next = of[at + 1] ?? of[at - 1];
        letGo(d.id);
        await refresh();
        // the keyboard goes on from the row that took its place, or from the button that adds the next one
        requestAnimationFrame(() => (row(next?.id) ?? page.current?.querySelector<HTMLElement>("[data-add]"))?.focus());
      } catch { setTrouble(t("notDeleted", { name })); }
      setLeaving(null);
    })(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ask` only sets state
  }), [navigate, qc, refresh, t]);

  const erase = async (c: Collection) => {
    if (!(await ask({ title: t("deleteCollection.title", { name: isolate(c.name) }), body: t("deleteCollection.body"), action: t("deleteCollection.action"), danger: true }))) return;
    setTrouble(null);
    try {
      unwrap(await (await api()).DELETE("/api/v1/collections/{cid}", { params: { path: { cid: c.id } } }));
      forget(c.id);
      if (collection === c.id) go(null);
      await refresh();
      requestAnimationFrame(() => page.current?.querySelector<HTMLElement>("[data-collection]")?.focus());
    } catch { setTrouble(t("notDeleted", { name: isolate(c.name) })); }
  };
  const made = (c: Collection | null) => {
    setNaming(false);
    if (!room) requestAnimationFrame(() => page.current?.querySelector<HTMLElement>("[data-shelf] [aria-haspopup=menu]")?.focus());
    if (!c) return;
    qc.setQueryData<Collection[]>(["collections"], (all) => [...(all ?? []), c]); // so it opens at once
    go(c.id);
    void refresh();
  };

  // Files can be dropped anywhere on the page. Entering a part of it counts up and leaving counts down, so moving over
  // the rows does not make the answer flicker.
  const [over, setOver] = useState(false), depth = useRef(0);
  const holds = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const drop = {
    onDragEnter: (e: DragEvent) => { if (!holds(e)) return; e.preventDefault(); depth.current += 1; setOver(true); },
    onDragOver: (e: DragEvent) => { if (!holds(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; },
    onDragLeave: (e: DragEvent) => { if (!holds(e)) return; depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setOver(false); },
    onDrop: (e: DragEvent) => { if (!holds(e)) return; e.preventDefault(); depth.current = 0; setOver(false); add(dropped(e.dataTransfer), open); },
  };

  const noScans = supported.data && !supported.data.ocr.available && t("noScans"), reads = t(noScans ? "readsText" : "reads");
  const choose = () => files.current?.click();
  const shelf = { all: all.data?.length, collections: collections.data ?? [], open, onOpen: go, onDelete: (c: Collection) => void erase(c) };
  const bar = (
    <PageBar title={t("title")}>
      {/* with no room for a sentence the field says "Search": the collection is named right under it */}
      {!nothing && <Find label={open ? t("searchIn", { name: isolate(open.name) }) : t("searchAll")} hint={room ? undefined : t("common:nav.search")} />}
      <input ref={files} type="file" multiple hidden aria-label={t("upload")} accept={supported.data?.extensions.join(",")} onChange={(e) => { add([...(e.target.files ?? [])].map((file) => ({ file })), open); e.target.value = ""; }} />
      <Tip label={reads}><Button data-add onClick={choose}><Plus aria-hidden />{t("upload")}</Button></Tip>
    </PageBar>
  );

  return (
    <div ref={page} className="relative h-full" {...drop}>
      <Page flush className="flex-row" bar={bar}>
        {room && <Collections {...shelf} naming={naming} failed={collections.isError && !collections.data} onNaming={setNaming} onMade={made} onRetry={() => void collections.refetch()} />}
        {/* the lines above and below the documents begin and end where the rows do, also in a window wider than those */}
        <div className="flex min-w-0 flex-1 flex-col [--edge:max(28px,calc((100%_-_1080px)/2_+_28px))] max-[1000px]:[--edge:20px]">
          {/* without the column the choice stands above the documents; a new collection is named in its place */}
          {!room && (
            <div data-shelf className="flex min-h-12 shrink-0 items-center border-b border-border px-(--edge) py-2">
              {naming ? <NewCollection onDone={made} className="min-w-0 flex-1 flex-nowrap [&_input]:flex-[0_1_320px]" /> : <CollectionMenu {...shelf} onNew={() => setNaming(true)} />}
            </div>
          )}
          <Adding />
          <div className="[&>div]:px-(--edge)">
            {trouble && <Notice tone="danger" action={<ToolButton icon={X} label={t("common:actions.close")} onClick={() => setTrouble(null)} />}><span className="[overflow-wrap:anywhere]">{trouble}</span></Notice>}
            {/* with no column to say it in, the collections menu would only look empty */}
            {!room && collections.isError && !collections.data && <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void collections.refetch()}>{t("common:actions.retry")}</Button>}>{t("collectionsFailed")}</Notice>}
            <LeftOuts files={leftOut} reads={reads} onRetry={(again) => again.forEach((x) => add(x.file ? [{ file: x.file }] : [], x.into ?? null, true))} />
          </div>
          <div ref={scroller} onScroll={(e) => { place.top = e.currentTarget.scrollTop; }} className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[1080px] px-5 pb-12 max-[1000px]:px-3">
              {searching ? <div className="pt-5"><Results q={q} collection={open} onClear={() => search("")} onAll={() => go(null)} /></div>
                : docs.isError && !rows ? <div className="pt-6"><Failed onRetry={() => void docs.refetch()}>{t("listFailed")}</Failed></div>
                : !rows ? <Loading label={t("loading")} className="mt-9" />
                : rows.length === 0 ? (open ? <Empty title={t("bare.title", { name: isolate(open.name) })} body={t("bare.body")} className="[&>h2]:max-w-full [&>h2]:[overflow-wrap:anywhere] [&>p]:text-balance" action={<Button variant="secondary" onClick={choose}>{t("first.choose")}</Button>} /> : (
                  <div onClick={choose} className="mx-auto mt-[min(9vh,72px)] flex max-w-[600px] cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed border-border-strong px-8 py-12 text-center transition-colors hover:border-brass">
                    <span aria-hidden className="flex gap-2">{["a.pdf", "a.docx", "a.pptx", "a.epub", "a.md", ...(noScans ? [] : ["a.jpg"])].map((f) => <FileGlyph key={f} name={f} />)}</span>
                    <h2 className="title-serif mt-5 text-[1.4375rem] leading-8">{t("first.title")}</h2>
                    <p className="mt-1.5 max-w-[46ch] text-[0.875rem] leading-[1.3125rem] text-muted">{t("first.body")} {reads}</p>
                    {noScans && <p className="mt-2 max-w-[46ch] text-[0.8125rem] leading-[1.1875rem] text-muted">{noScans}</p>}
                    <Button variant="secondary" className="mt-6" onClick={(e) => { e.stopPropagation(); choose(); }}>{t("first.choose")}</Button>
                  </div>
                ))
                : <><DocList docs={rows} leaving={leaving} on={on} /><p className="px-2 pt-4 text-[0.78125rem] leading-[1.125rem] text-muted">{t("dropAnywhere")} {reads} {noScans}</p></>}
            </div>
          </div>
          <SearchModel />
        </div>
      </Page>
      {over && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 top-bar z-30 bg-bg p-3 transition-opacity duration-150 starting:opacity-0">
          <div className="flex h-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brass px-8 text-center">
            <p role="status" className="title-serif max-w-[30ch] text-[1.625rem] leading-9 [overflow-wrap:anywhere]">{open ? t("over.in", { name: isolate(open.name) }) : t("over.all")}</p>
            <p className="mt-2 max-w-[52ch] text-balance text-[0.875rem] leading-[1.3125rem] text-text-2">{reads} {noScans}</p>
          </div>
        </div>
      )}
      {asking}
    </div>
  );
}
