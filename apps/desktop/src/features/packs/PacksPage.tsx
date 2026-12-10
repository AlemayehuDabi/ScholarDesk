import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Badge, Button, ProgressBar } from "@/components/ui";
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
  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <div><h1 className="text-2xl font-semibold">{t("title")}</h1><p className="text-sm text-muted">{t("subtitle")}</p></div>
      <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">{t("honesty")}</p>
      {error && <p role="alert" className="text-sm text-danger">{t("error", { error })}</p>}

      <section aria-label={t("installed")} className="space-y-3">
        <h2 className="font-semibold">{t("installed")}</h2>
        {installed.data?.length === 0 && <p className="text-sm text-muted">{t("noneInstalled")}</p>}
        <ul className="space-y-2">
          {installed.data?.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3">
              <BookOpen className="size-5 text-muted" aria-hidden />
              <div className="min-w-0 flex-1"><div className="font-medium">{p.title}</div>
                <div className="text-xs text-muted">{p.broken ? t("broken") : [p.language, t("articles", { count: p.articles ?? 0 }), fmtSize(p.sizeBytes)].filter(Boolean).join(" · ")}</div></div>
              {!p.broken && <Button size="sm" variant="secondary" onClick={() => setBrowse(p)}>{t("browse")}</Button>}
              <Button size="icon" variant="ghost" aria-label={t("remove", { name: p.title })} onClick={() => void remove(p)}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
        <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
          <h3 className="text-sm font-medium">{t("import")}</h3>
          <p className="text-xs text-muted">{t("importHelp")}</p>
          {isTauri() ? <Button size="sm" variant="secondary" disabled={!!busy.import} onClick={() => void chooseFile()}>{t("chooseFile")}</Button> : (
            <div className="flex gap-2"><input aria-label={t("pathLabel")} value={path} onChange={(e) => setPath(e.target.value)} placeholder="/media/usb/wikipedia.zim" dir="ltr" className="flex-1 rounded border border-border bg-bg px-2 py-1.5 text-sm" />
              <Button size="sm" variant="secondary" disabled={!path.trim() || !!busy.import} onClick={() => void importFrom(path.trim())}>{t("importRun")}</Button></div>
          )}
          {busy.import && <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{busy.import.m || t("importing")}</p><ProgressBar value={busy.import.p} label={t("importing")} /></div>}
        </div>
      </section>

      <section aria-label={t("catalog")} className="space-y-3">
        <div className="flex flex-wrap items-center gap-2"><h2 className="me-auto font-semibold">{t("catalog")}</h2>
          <div role="group" aria-label={t("language")} className="flex gap-1">
            {["all", ...langs].map((l) => <Button key={l} size="sm" aria-pressed={lang === l} variant={lang === l ? "primary" : "secondary"} onClick={() => setLang(l)}>{l === "all" ? t("allLanguages") : (catalog.data?.find((p) => p.language === l)?.language_name ?? l)}</Button>)}
          </div></div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map((p) => {
            const b = busy[p.id];
            return (
              <li key={p.id} className="space-y-2 rounded-lg border border-border bg-surface p-3">
                <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><div className="font-medium">{p.title}</div><div className="text-xs text-muted">{p.language_name} · {fmtSize(p.size_bytes)}</div></div>
                  {p.installed && <Badge className="border-ok text-ok">{t("installedBadge")}</Badge>}</div>
                <p className="text-sm text-muted">{p.description}</p>
                {b ? <div role="status" aria-live="polite" className="space-y-1 text-xs"><p>{b.m || t("downloading")}</p><ProgressBar value={b.p} label={t("downloading")} /></div>
                  : !p.installed && <><Button size="sm" disabled={!p.fits} onClick={() => void download(p)} aria-label={t("download", { name: p.title })}>{t("downloadSize", { size: fmtSize(p.size_bytes) })}</Button>
                    {!p.fits && <p className="text-xs text-danger">{t("noSpace")}</p>}</>}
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
