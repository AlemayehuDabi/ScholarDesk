import { useQuery } from "@tanstack/react-query";
import { FileText, FolderPlus, Search, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Badge, Button, Card, ProgressBar } from "@/components/ui";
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
      <aside aria-label={t("collections")} className="hidden w-56 shrink-0 flex-col border-e border-border p-2 md:flex">
        <h2 className="px-2 py-1 text-xs font-medium uppercase text-muted">{t("collections")}</h2>
        <button type="button" onClick={() => setCollectionId(null)} className={cn("rounded-md px-2 py-1.5 text-start text-sm hover:bg-surface-2", collectionId === null && "bg-surface-2 font-medium")}>
          {t("allDocuments")}
        </button>
        {collections.data?.map((c) => (
          <div key={c.id} className="group flex items-center">
            <button type="button" onClick={() => setCollectionId(c.id)} className={cn("min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-start text-sm hover:bg-surface-2", collectionId === c.id && "bg-surface-2 font-medium")}>
              {c.name} <span className="text-xs text-muted">({c.doc_count})</span>
            </button>
            <button type="button" aria-label={`${t("deleteCollection")}: ${c.name}`} onClick={() => void deleteCollection(c.id)} className="p-1 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); void createCollection(); }}>
          <input aria-label={t("collectionName")} placeholder={t("newCollection")} value={newName} onChange={(e) => setNewName(e.target.value)} className="min-w-0 flex-1 rounded-md border border-border bg-bg px-2 py-1 text-sm" />
          <Button size="icon" variant="secondary" type="submit" aria-label={t("create")}><FolderPlus className="size-4" /></Button>
        </form>
      </aside>

      <section
        className={cn("min-w-0 flex-1 overflow-y-auto p-6", dragging && "bg-surface-2")}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
      >
        <div className="mx-auto max-w-3xl space-y-4">
          <header className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold">{t("title")}</h1>
              <p className="text-sm text-muted">{t("subtitle")}</p>
            </div>
            <input ref={fileInput} type="file" multiple hidden aria-label={t("upload")} accept={supported.data?.extensions.join(",")} onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
            <Button onClick={() => fileInput.current?.click()}><Upload className="size-4" aria-hidden />{t("upload")}</Button>
          </header>
          <p className="text-xs text-muted">{t("supported")}</p>

          {embedding.data && !embedding.data.installed && (
            <Card className="flex flex-wrap items-center gap-3 p-3 text-sm" role="note">
              <span className="min-w-0 flex-1">{t("embedBanner")}</span>
              {embedJob.state.status === "running" ? (
                <div className="w-48"><ProgressBar value={embedJob.state.progress} label={embedJob.state.message} /></div>
              ) : (
                <Button size="sm" onClick={downloadEmbedding}>{t("embedButton")}</Button>
              )}
            </Card>
          )}
          {supported.data && !supported.data.ocr.available && <p className="text-xs text-muted">{t("ocrMissing")}</p>}
          {notice && <div role="status" className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">{notice}</div>}

          <label className="relative block">
            <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted" aria-hidden />
            <input type="search" aria-label={t("search")} placeholder={t("search")} value={query} onChange={(e) => setQuery(e.target.value)} className="w-full rounded-md border border-border bg-surface py-2 pe-3 ps-9 text-sm" />
          </label>

          {debounced.length > 1 ? (
            <section aria-label={t("searchResults")} className="space-y-2">
              {results.data?.hits.length === 0 && <p className="text-muted">{t("noResults")}</p>}
              {results.data?.hits.map((h) => (
                <Link key={h.chunkId} to={`/reader/${h.docId}?${new URLSearchParams({ ...(h.slide ?? h.page ? { page: String(h.slide ?? h.page) } : {}), hl: h.chunkId })}`} className="block rounded-lg border border-border bg-surface p-3 hover:border-accent">
                  <div className="mb-1 flex items-center gap-2 text-xs text-muted">
                    <span className="font-medium text-text">{h.title}</span>
                    {h.slide != null ? t("slide", { n: h.slide }) : h.page != null ? t("page", { n: h.page }) : h.heading}
                  </div>
                  <p className="line-clamp-3 text-sm">{h.text}</p>
                </Link>
              ))}
            </section>
          ) : list.length === 0 ? (
            <Card className="py-10 text-center text-muted">{docs.isSuccess ? t("empty") : ""}</Card>
          ) : (
            <ul className="space-y-2">
              {list.map((d) => <DocItem key={d.id} d={d} live={progress[d.id]} onAsk={() => ask(d)} onDelete={() => void remove(d)} onRetry={() => void reingest(d)} />)}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function DocItem({ d, live, onAsk, onDelete, onRetry }: { d: DocRow; live?: { p: number; m: string }; onAsk: () => void; onDelete: () => void; onRetry: () => void }) {
  const { t } = useTranslation("library");
  const busy = d.status !== "ready" && d.status !== "error";
  return (
    <li>
      <Card className="flex items-start gap-3 p-3">
        <FileText className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {d.status === "ready" ? <Link to={`/reader/${d.id}`} className="truncate font-medium hover:underline">{d.title}</Link> : <span className="truncate font-medium">{d.title}</span>}
            <Badge className={cn(d.status === "error" && "border-danger text-danger", d.status === "ready" && "border-ok text-ok")}>{t(`status.${d.status}`)}</Badge>
          </div>
          <div className="text-xs text-muted">{d.original_name}{d.pages ? ` · ${t("pages", { count: d.pages })}` : ""}</div>
          {busy && <div className="mt-2" role="status"><div className="mb-1 text-xs text-muted">{live?.m ?? t(`status.${d.status}`)}</div><ProgressBar value={live?.p ?? 0.05} label={t(`status.${d.status}`)} /></div>}
          {d.status === "error" && <p role="alert" className="mt-1 text-sm text-danger">{d.error}</p>}
          {d.warnings.map((w) => <p key={w} className="mt-1 text-xs text-muted">{t("warning")}: {w}</p>)}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {d.status === "ready" && <Button size="sm" variant="secondary" onClick={onAsk}>{t("ask")}</Button>}
          {d.status === "error" && <Button size="sm" variant="secondary" onClick={onRetry}>{t("reingest")}</Button>}
          <Button size="icon" variant="ghost" aria-label={`${t("delete")} ${d.title}`} onClick={onDelete}><Trash2 className="size-4" /></Button>
        </div>
      </Card>
    </li>
  );
}
