import { Cpu, Download, FolderOpen, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, PageHeader, ProgressBar, SectionHead } from "@/components/ui";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { pickFile } from "@/lib/platform";
import { useCatalog, useEngine, useHardware, useInstalled, useRefreshModels, startImport, startJob } from "./hooks";

const TIERS = ["lite", "standard", "pro"] as const;
const rowsBox = "overflow-hidden rounded-xl border border-border bg-surface";

export function ModelsPage() {
  const { t } = useTranslation("models");
  const hw = useHardware();
  const catalog = useCatalog();
  const installed = useInstalled();
  const engine = useEngine();
  const refresh = useRefreshModels();
  const job = useJob();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [path, setPath] = useState("");

  const act = async (id: string, kind: "download" | "activate") => {
    setBusyId(id);
    const final = await job.run(() => startJob(kind === "download" ? "/api/v1/models/download" : "/api/v1/models/activate", id));
    if (kind === "download" && final.status === "done") await job.run(() => startJob("/api/v1/models/activate", id));
    setBusyId(null);
    void refresh();
  };
  const remove = async (id: string) => {
    await (await api()).DELETE("/api/v1/models/{model_id}", { params: { path: { model_id: id } } });
    void refresh();
  };
  const doImport = async () => {
    if (!path.trim()) return;
    setBusyId("import");
    const final = await job.run(() => startImport(path.trim()));
    setBusyId(null);
    if (final.status === "done") setPath("");
    void refresh();
  };
  const browse = async () => {
    const p = await pickFile(["gguf"]);
    if (p) setPath(p);
  };

  const running = job.state.status === "running";
  const h = hw.data;
  return (
    <div className="mx-auto max-w-[1120px] px-10 pb-20 pt-9">
      <PageHeader title={t("title")} description={t("subtitle")} />

      <div className="mb-8 overflow-hidden rounded-xl border border-border bg-surface">
        <div className="grid gap-px bg-border md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <div className="bg-surface p-6">
            <div className="mb-3 flex items-center gap-2.5">
              <Cpu className="size-4 text-brass-ink" aria-hidden />
              <h2 className="font-medium">{t("yourComputer")}</h2>
            </div>
            {h && (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-muted">{t("memory")}</dt><dd className="tabular-nums" dir="auto">{t("ram", { free: h.free_ram_gb, total: h.total_ram_gb })}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">{t("gpu")}</dt><dd dir="auto">{h.gpus.length ? h.gpus.map((g) => g.name).join(", ") : t("noGpu")}</dd></div>
              </dl>
            )}
            <div className="mt-4 text-sm" role="status">
              {engine.data?.found ? <span className="text-text-2">{t("engineReady")}</span> : <span className="text-danger">{t("engineMissing")}</span>}
            </div>
          </div>
          <div className="bg-surface p-6">
            {h && (
              <>
                <p className="title-serif mb-4 text-[1.15rem] leading-snug">{t("tierSummary", { tier: t(`tier.${h.tier}`) })}</p>
                <ol className="grid grid-cols-3 gap-1.5" aria-label={t("tierScale")}>
                  {TIERS.map((tier) => {
                    const here = h.tier === tier;
                    return (
                      <li key={tier} aria-current={here ? "true" : undefined}>
                        <div className={cn("h-1.5 rounded-full", here ? "bg-brass" : "bg-surface-2")} />
                        <div className={cn("mt-2 text-sm", here ? "font-medium text-text" : "text-muted")}>{t(`tier.${tier}`)}</div>
                        {here && <div className="text-xs text-brass-ink">{t("youAreHere")}</div>}
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>
        </div>
      </div>

      {running && (
        <div role="status" aria-live="polite" className="mb-8 rounded-xl border border-border bg-surface p-5">
          <div className="mb-2.5 text-sm">{job.state.message || t("downloading")}</div>
          <ProgressBar value={job.state.progress} label={t("downloading")} />
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => void job.cancel()}>
            {t("stop", { ns: "chat" })}
          </Button>
        </div>
      )}
      {job.state.status === "error" && (
        <div className="mb-8 rounded-xl border border-danger bg-danger-wash p-4 text-danger" role="alert">{t("failed", { error: job.state.error })}</div>
      )}

      <section aria-labelledby="installed-h" className="mb-9">
        <SectionHead title={t("installedTitle")} />
        <h2 id="installed-h" className="sr-only">{t("installedTitle")}</h2>
        {installed.data?.length ? (
          <ul className={rowsBox}>
            {installed.data.map((m) => (
              <li key={m.id} className="flex items-center gap-3 border-t border-border px-[18px] py-3 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <div dir="auto" className="truncate font-medium">{m.name}</div>
                  {m.size_bytes > 0 && <div className="text-[13px] text-muted">{t("size", { gb: (m.size_bytes / 1024 ** 3).toFixed(1) })}</div>}
                </div>
                {m.active ? (
                  <Badge tone="ok">{t("active")}</Badge>
                ) : (
                  <Button size="sm" disabled={running} onClick={() => void act(m.id, "activate")}>{t("use")}</Button>
                )}
                {m.backend === "llama-server" && (
                  <Button variant="ghost" size="icon" aria-label={`${t("delete")} ${m.name}`} disabled={m.active || running} onClick={() => void remove(m.id)}>
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t("empty")}</p>
        )}
      </section>

      <section aria-labelledby="catalog-h" className="mb-9">
        <SectionHead title={t("catalogTitle")} />
        <h2 id="catalog-h" className="sr-only">{t("catalogTitle")}</h2>
        <ul className={rowsBox}>
          {catalog.data?.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border px-[18px] py-3.5 first:border-t-0">
              <div className="min-w-0 flex-1 basis-64">
                <div className="flex flex-wrap items-center gap-2">
                  <span dir="auto" className="font-medium">{m.name}</span>
                  {m.recommended && <Badge tone="brass">{t("recommended")}</Badge>}
                </div>
                <p dir="auto" className="mt-0.5 text-[13px] text-muted">{m.notes}</p>
                {!m.fits && !m.installed && <p className="mt-1 text-xs text-danger">{t("needsMemory")}</p>}
              </div>
              <Badge tone={h?.tier === m.tier ? "brass" : "neutral"}>{t(`tier.${m.tier}`)}</Badge>
              <div className="w-40 whitespace-nowrap text-[13px] text-text-2">
                <div className="tabular-nums" dir="auto">{t("size", { gb: m.size_gb.toFixed(1) })}</div>
                <div className="text-muted">{t("license")}: {m.license}</div>
              </div>
              <div className="flex w-32 justify-end">
                {m.installed ? (
                  <Badge tone={m.active ? "ok" : "neutral"}>{m.active ? t("active") : t("installed")}</Badge>
                ) : (
                  <Button size="sm" variant="secondary" disabled={running} onClick={() => void act(m.id, "download")}>
                    <Download aria-hidden /> {busyId === m.id && running ? t("downloading") : t("download")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-surface p-6">
        <h2 className="title-serif mb-1 text-[1.15rem]">{t("importTitle")}</h2>
        <p className="mb-4 text-sm text-muted">{t("importHelp")}</p>
        <div className="flex gap-2">
          <input
            aria-label={t("importPath")} placeholder={t("importPath")} value={path} onChange={(e) => setPath(e.target.value)} dir="ltr"
            className="h-9 min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-3 text-sm"
          />
          <Button variant="secondary" onClick={() => void browse()}><FolderOpen aria-hidden />{t("browse")}</Button>
          <Button disabled={!path.trim() || running} onClick={() => void doImport()}>{t("importButton")}</Button>
        </div>
      </section>
    </div>
  );
}
