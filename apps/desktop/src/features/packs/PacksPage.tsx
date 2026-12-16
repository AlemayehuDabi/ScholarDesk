import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, PageHeader, ProgressBar, SectionHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, unwrap } from "@/lib/api";
import { isTauri } from "@/lib/backend";
import { pickFile } from "@/lib/platform";
import { streamJob } from "@/lib/sse";
import { BrowseDialog } from "./BrowseDialog";

export interface CatalogPack { id: string; title: string; language: string; language_name: string; description: string; size_bytes: number; installed: boolean; fits: boolean; license: string; filename: string }
export interface InstalledPack { id: string; filename: string; title: string; language?: string; description?: string; articles?: number; fullText?: boolean; sizeBytes: number; broken: boolean }

export const fmtSize = (b: number): string => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

/** Offline reference libraries (Wikipedia and subject editions): install, import from USB, browse, remove. */
export function PacksPage() {
  const { t } = useTranslation("packs");
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ["packs-catalog"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/catalog")) as unknown as CatalogPack[] });
  const installed = useQuery({ queryKey: ["packs-installed"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/installed")) as unknown as InstalledPack[] });
  const [lang, setLang] = useState<string>("all");
  const [busy, setBusy] = useState<Record<string, { p: number; m: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [browse, setBrowse] = useState<InstalledPack | null>(null);
  const [params, setParams] = useSearchParams();
  const [openPath, setOpenPath] = useState<string | null>(null);
  // a citation in chat links here: /packs?pack=<id>&article=<path>
  useEffect(() => {
    const id = params.get("pack"), art = params.get("article");
    if (!id || !installed.data) return;
    const p = installed.data.find((x) => x.id === id && !x.broken);
    if (p) { setBrowse(p); setOpenPath(art || null); }
    setParams({}, { replace: true });
  }, [params, installed.data, setParams]);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["packs-catalog"] }), qc.invalidateQueries({ queryKey: ["packs-installed"] })]);

  const follow = async (key: string, jobId: string) => {
    let failed: string | null = null;
    setBusy((b) => ({ ...b, [key]: { p: 0, m: "" } }));
    try {
      await streamJob(jobId, { onProgress: (p, m) => setBusy((b) => ({ ...b, [key]: { p, m } })), onError: (e, cancelled) => { if (!cancelled) failed = e; } });
    } finally {
      setBusy((b) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== key)));
    }
    setError(failed);
    await refresh();
  };
  const download = async (p: CatalogPack) => {
    setError(null);
    try { await follow(p.id, unwrap(await (await api()).POST("/api/v1/packs/download", { body: { id: p.id } })).jobId); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const importFrom = async (file: string) => {
    setError(null);
    try { await follow("import", unwrap(await (await api()).POST("/api/v1/packs/import", { body: { path: file } })).jobId); setPath(""); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const chooseFile = async () => { const f = await pickFile(["zim"]); if (f) await importFrom(f); };
  const remove = async (p: InstalledPack) => {
    if (!window.confirm(t("confirmRemove", { name: p.title }))) return;
    await (await api()).DELETE("/api/v1/packs/{pack_id}", { params: { path: { pack_id: p.id } } });
    await refresh();
  };

  const langs = [...new Set((catalog.data ?? []).map((p) => p.language))];
  const shown = (catalog.data ?? []).filter((p) => lang === "all" || p.language === lang);
  const usable = (installed.data ?? []).filter((p) => !p.broken);
  const totalBytes = usable.reduce((n, p) => n + p.sizeBytes, 0);
  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <PageHeader title={t("title")} description={t("subtitle")} />
      <p className="mb-8 max-w-[75ch] rounded-lg border border-brass-rule bg-brass-wash px-4 py-3 text-sm text-text-2">{t("honesty")}</p>
      {error && <p role="alert" className="mb-6 rounded-lg bg-danger-wash px-4 py-3 text-sm text-danger">{t("error", { error })}</p>}

      <section aria-label={t("installed")} className="mb-10 space-y-3">
        <SectionHead title={t("installed")} action={totalBytes > 0 ? <span className="tabular-nums" dir="auto">{t("diskUsed", { size: fmtSize(totalBytes) })}</span> : undefined} />
        {totalBytes > 0 && (
          <div role="img" aria-label={t("diskUsed", { size: fmtSize(totalBytes) })} className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
            {usable.map((p, i) => <span key={p.id} className="h-full bg-brass" style={{ width: `${(p.sizeBytes / totalBytes) * 100}%`, opacity: 1 - (i % 4) * 0.22 }} />)}
          </div>
        )}
        {installed.data?.length === 0 && <p className="text-sm text-muted">{t("noneInstalled")}</p>}
        <ul className="overflow-hidden rounded-xl border border-border bg-surface empty:hidden">
          {installed.data?.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3.5 border-t border-border px-[18px] py-3.5 first:border-t-0">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-text-2"><BookOpen className="size-4" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <div dir="auto" className="font-medium">{p.title}</div>
                {p.broken ? <div className="text-[13px] text-danger">{t("broken")}</div> : (
                  <div className="flex flex-wrap gap-x-4 text-[13px] text-muted">
                    {p.language && <span>{p.language}</span>}
                    <span className="tabular-nums">{t("articles", { count: p.articles ?? 0 })}</span>
                    <span className="tabular-nums" dir="auto">{fmtSize(p.sizeBytes)}</span>
                  </div>
                )}
              </div>
              {!p.broken && <Button size="sm" variant="secondary" onClick={() => setBrowse(p)}>{t("browse")}</Button>}
              <Button size="icon" variant="ghost" aria-label={t("remove", { name: p.title })} onClick={() => void remove(p)}><Trash2 aria-hidden /></Button>
            </li>
          ))}
        </ul>
        <div className="space-y-2 rounded-xl border border-dashed border-border-strong p-4">
          <h3 className="text-sm font-medium">{t("import")}</h3>
          <p className="text-[13px] text-muted">{t("importHelp")}</p>
          {isTauri() ? <Button size="sm" variant="secondary" disabled={!!busy.import} onClick={() => void chooseFile()}>{t("chooseFile")}</Button> : (
            <div className="flex gap-2"><input aria-label={t("pathLabel")} value={path} onChange={(e) => setPath(e.target.value)} placeholder="/media/usb/wikipedia.zim" dir="ltr" className="h-9 flex-1 rounded-lg border border-border-strong bg-surface px-3 text-sm" />
              <Button size="sm" variant="secondary" className="h-9" disabled={!path.trim() || !!busy.import} onClick={() => void importFrom(path.trim())}>{t("importRun")}</Button></div>
          )}
          {busy.import && <div role="status" aria-live="polite" className="space-y-1.5 text-sm"><p>{busy.import.m || t("importing")}</p><ProgressBar value={busy.import.p} label={t("importing")} /></div>}
        </div>
      </section>

      <section aria-label={t("catalog")} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2"><h2 className="me-auto text-[15px] font-semibold">{t("catalog")}</h2>
          <div role="group" aria-label={t("language")} className="inline-flex gap-0.5 rounded-lg border border-border bg-surface-2 p-[3px]">
            {["all", ...langs].map((l) => (
              <button
                key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}
                className={cn("h-7 rounded-md px-3 text-[13px] text-muted", lang === l && "bg-surface font-medium text-text shadow-raised")}
              >
                {l === "all" ? t("allLanguages") : (catalog.data?.find((p) => p.language === l)?.language_name ?? l)}
              </button>
            ))}
          </div></div>
        <ul className="overflow-hidden rounded-xl border border-border bg-surface">
          {shown.map((p) => {
            const b = busy[p.id];
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border px-[18px] py-3.5 first:border-t-0">
                <div className="min-w-0 flex-1 basis-72">
                  <div dir="auto" className="font-medium">{p.title}</div>
                  <p dir="auto" className="mt-0.5 text-[13px] text-muted">{p.description}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted"><span>{p.language_name}</span><span className="tabular-nums" dir="auto">{fmtSize(p.size_bytes)}</span></div>
                </div>
                <div className="flex w-52 flex-col items-end gap-1.5">
                  {p.installed && <Badge tone="ok">{t("installedBadge")}</Badge>}
                  {b ? <div role="status" aria-live="polite" className="w-full space-y-1.5 text-xs"><p>{b.m || t("downloading")}</p><ProgressBar value={b.p} label={t("downloading")} /></div>
                    : !p.installed && <><Button size="sm" variant="secondary" disabled={!p.fits} onClick={() => void download(p)} aria-label={t("download", { name: p.title })}>{t("downloadSize", { size: fmtSize(p.size_bytes) })}</Button>
                      {!p.fits && <p className="text-xs text-danger">{t("noSpace")}</p>}</>}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">{t("licence")}</p>
      </section>
      {browse && <BrowseDialog pack={browse} initialPath={openPath} onClose={() => { setBrowse(null); setOpenPath(null); }} />}
    </div>
  );
}
