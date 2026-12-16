import { useQuery } from "@tanstack/react-query";
import { FolderPlus, Library, Search, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Badge, Button, Card, PageHeader, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { streamJob } from "@/lib/sse";
import { uploadFile } from "@/lib/upload";
import { useCollections, useDocs, useEmbeddingStatus, useRefreshLibrary, useSupported, type DocRow } from "./hooks";

interface SearchHit { chunkId: string; docId: string; title: string; page: number | null; slide: number | null; heading: string; text: string }

export function LibraryPage() {
  const { t } = useTranslation("library");
  const navigate = useNavigate();
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const docs = useDocs(collectionId);
  const collections = useCollections();
  const supported = useSupported();
  const embedding = useEmbeddingStatus();
  const refresh = useRefreshLibrary();
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<Record<string, { p: number; m: string }>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [newName, setNewName] = useState("");
  const [query, setQuery] = useState("");
  const embedJob = useJob();

  const addFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      try {
        setNotice(t("uploading", { name: file.name }));
        const r = await uploadFile(file, collectionId);
        if (r.duplicate) setNotice(t("duplicate", { name: file.name }));
        else setNotice(null);
        await refresh();
        if (r.jobId) {
          void streamJob(r.jobId, {
            onProgress: (p, m) => setProgress((s) => ({ ...s, [r.docId]: { p, m } })),
            onDone: () => void refresh(),
            onError: () => void refresh(),
          }).finally(() => { setProgress((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== r.docId))); void refresh(); });
        }
      } catch (e) {
        setNotice(e instanceof Error ? e.message : t("unsupported", { name: file.name }));
      }
    }
  };

  const remove = async (d: DocRow) => {
    if (!window.confirm(t("confirmDelete", { name: d.title }))) return;
    await (await api()).DELETE("/api/v1/library/{doc_id}", { params: { path: { doc_id: d.id } } });
    void refresh();
  };
  const reingest = async (d: DocRow) => {
    await (await api()).POST("/api/v1/library/{doc_id}/reingest", { params: { path: { doc_id: d.id } } });
    void refresh();
  };
  const createCollection = async () => {
    if (!newName.trim()) return;
    await (await api()).POST("/api/v1/collections", { body: { name: newName.trim(), project_id: null } });
    setNewName("");
    void refresh();
  };
  const deleteCollection = async (id: string) => {
    await (await api()).DELETE("/api/v1/collections/{cid}", { params: { path: { cid: id } } });
    if (collectionId === id) setCollectionId(null);
    void refresh();
  };
  const ask = (d: DocRow) => navigate(`/chat?mode=qa&doc=${d.id}`);
  const downloadEmbedding = () => void embedJob.run(async () => unwrap(await (await api()).POST("/api/v1/models/embedding/download")).jobId).then(() => embedding.refetch());

  // debounced hybrid search across the whole library (or the selected collection)
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const id = setTimeout(() => setDebounced(query.trim()), 300); return () => clearTimeout(id); }, [query]);
  const results = useQuery({
    queryKey: ["library-search", debounced, collectionId], enabled: debounced.length > 1,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/library/search", { params: { query: { q: debounced, collection_id: collectionId, limit: 8 } } })) as unknown as { hits: SearchHit[] },
  });

  const list = docs.data ?? [];
  return (
    <div className="flex h-full">
      <aside aria-label={t("collections")} className="hidden w-60 shrink-0 flex-col gap-0.5 border-e border-border p-3 pt-9 md:flex">
        <h2 className="px-2.5 pb-1.5 text-xs font-medium text-muted">{t("collections")}</h2>
        <button type="button" onClick={() => setCollectionId(null)} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-start text-sm text-text-2 hover:bg-surface-2", collectionId === null && "border border-border bg-surface font-medium text-text")}>
          <Library className="size-4 shrink-0 text-muted" aria-hidden />{t("allDocuments")}
        </button>
        {collections.data?.map((c) => (
          <div key={c.id} className="group flex items-center">
            <button type="button" onClick={() => setCollectionId(c.id)} className={cn("flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-start text-sm text-text-2 hover:bg-surface-2", collectionId === c.id && "border border-border bg-surface font-medium text-text")}>
              <span className="size-2 shrink-0 rounded-sm bg-brass" aria-hidden />
              <span className="truncate" dir="auto">{c.name}</span>
              <span className="ms-auto text-xs tabular-nums text-muted">({c.doc_count})</span>
            </button>
            <button type="button" aria-label={`${t("deleteCollection")}: ${c.name}`} onClick={() => void deleteCollection(c.id)} className="p-1 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        <form className="mt-3 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void createCollection(); }}>
          <input aria-label={t("collectionName")} placeholder={t("newCollection")} value={newName} onChange={(e) => setNewName(e.target.value)} className="h-8 min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-2.5 text-sm" />
          <Button size="icon" variant="secondary" type="submit" aria-label={t("create")} className="size-8"><FolderPlus className="size-4" /></Button>
        </form>
      </aside>

      <section
        className={cn("min-w-0 flex-1 overflow-y-auto px-10 pb-20 pt-9", dragging && "bg-surface-2")}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
      >
        <div className="mx-auto max-w-[1000px] space-y-4">
          <PageHeader
            className="mb-5"
            title={t("title")} description={t("subtitle")}
            actions={
              <>
                <input ref={fileInput} type="file" multiple hidden aria-label={t("upload")} accept={supported.data?.extensions.join(",")} onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
                <Button onClick={() => fileInput.current?.click()}><Upload aria-hidden />{t("upload")}</Button>
              </>
            }
          />
          <div className="flex items-center gap-3.5 rounded-xl border border-dashed border-border-strong px-[18px] py-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-text-2"><Upload className="size-4" aria-hidden /></span>
            <div className="min-w-0">
              <p className="text-[15px] font-medium">{t("dropHere")}</p>
              <p className="text-[13px] text-muted">{t("supported")}</p>
            </div>
          </div>

          {embedding.data && !embedding.data.installed && (
            <Card className="flex flex-wrap items-center gap-3 border-brass-rule bg-brass-wash p-3 text-sm" role="note">
              <span className="min-w-0 flex-1">{t("embedBanner")}</span>
              {embedJob.state.status === "running" ? (
                <div className="w-48"><ProgressBar value={embedJob.state.progress} label={embedJob.state.message} /></div>
              ) : (
                <Button size="sm" onClick={downloadEmbedding}>{t("embedButton")}</Button>
              )}
            </Card>
          )}
          {supported.data && !supported.data.ocr.available && <p className="text-xs text-muted">{t("ocrMissing")}</p>}
          {notice && <div role="status" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">{notice}</div>}

          <label className="relative block">
            <Search className="pointer-events-none absolute start-3 top-[11px] size-4 text-muted" aria-hidden />
            <input type="search" aria-label={t("search")} placeholder={t("search")} value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 w-full rounded-lg border border-border-strong bg-surface pe-3 ps-9 text-sm" />
          </label>

          {debounced.length > 1 ? (
            <section aria-label={t("searchResults")} className="space-y-2">
              {results.data?.hits.length === 0 && <p className="text-muted">{t("noResults")}</p>}
              {results.data?.hits.map((h) => (
                <Link key={h.chunkId} to={`/reader/${h.docId}?${new URLSearchParams({ ...(h.slide ?? h.page ? { page: String(h.slide ?? h.page) } : {}), hl: h.chunkId })}`} className="block rounded-xl border border-border bg-surface p-3.5 hover:border-border-strong">
                  <div className="mb-1 flex items-center gap-2 text-xs text-muted">
                    <span className="font-medium text-text">{h.title}</span>
                    {h.slide != null ? t("slide", { n: h.slide }) : h.page != null ? t("page", { n: h.page }) : h.heading}
                  </div>
                  <p className="read line-clamp-3 text-[15px]">{h.text}</p>
                </Link>
              ))}
            </section>
          ) : list.length === 0 ? (
            <Card className="py-12 text-center text-muted">{docs.isSuccess ? t("empty") : ""}</Card>
          ) : (
            <ul className="overflow-hidden rounded-xl border border-border bg-surface">
              {list.map((d) => <DocItem key={d.id} d={d} live={progress[d.id]} onAsk={() => ask(d)} onDelete={() => void remove(d)} onRetry={() => void reingest(d)} />)}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

const GLYPH: Record<string, string> = { pdf: "bg-[#a5463b]", docx: "bg-[#335c94]", doc: "bg-[#335c94]", pptx: "bg-[#b8693a]", ppt: "bg-[#b8693a]", epub: "bg-[#5b6e4a]", jpg: "bg-[#6b5a8e]", jpeg: "bg-[#6b5a8e]", png: "bg-[#6b5a8e]" };

/** A small document glyph, coloured by file type. */
function FileGlyph({ name }: { name: string }) {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  return (
    <span aria-hidden className={cn("grid h-9 w-[30px] shrink-0 place-items-end justify-items-center rounded-s-[3px] rounded-e-lg pb-1 text-[9.5px] font-semibold uppercase leading-none text-white", GLYPH[ext] ?? "bg-[#4d5a56]")}>
      {ext.slice(0, 4)}
    </span>
  );
}

function DocItem({ d, live, onAsk, onDelete, onRetry }: { d: DocRow; live?: { p: number; m: string }; onAsk: () => void; onDelete: () => void; onRetry: () => void }) {
  const { t } = useTranslation("library");
  const busy = d.status !== "ready" && d.status !== "error";
  return (
    <li className="flex items-start gap-3.5 border-t border-border px-[18px] py-3 first:border-t-0 hover:bg-surface-2">
      <FileGlyph name={d.original_name ?? d.title} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {d.status === "ready" ? <Link to={`/reader/${d.id}`} className="truncate font-medium hover:underline" dir="auto">{d.title}</Link> : <span className="truncate font-medium">{d.title}</span>}
          <Badge tone={d.status === "error" ? "danger" : d.status === "ready" ? "ok" : "neutral"}>{t(`status.${d.status}`)}</Badge>
        </div>
        <div className="text-[13px] text-muted">{d.original_name}{d.pages ? ` · ${t("pages", { count: d.pages })}` : ""}</div>
        {busy && <div className="mt-2 max-w-sm" role="status"><div className="mb-1 text-xs text-muted">{live?.m ?? t(`status.${d.status}`)}</div><ProgressBar value={live?.p ?? 0.05} label={t(`status.${d.status}`)} /></div>}
        {d.status === "error" && <p role="alert" className="mt-1 text-sm text-danger">{d.error}</p>}
        {d.warnings.map((w) => <p key={w} className="mt-1 text-xs text-muted">{t("warning")}: {w}</p>)}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {d.status === "ready" && <Button size="sm" variant="secondary" onClick={onAsk}>{t("ask")}</Button>}
        {d.status === "error" && <Button size="sm" variant="secondary" onClick={onRetry}>{t("reingest")}</Button>}
        <Button size="icon" variant="ghost" className="size-8" aria-label={`${t("delete")} ${d.title}`} onClick={onDelete}><Trash2 className="size-4" /></Button>
      </div>
    </li>
  );
}
