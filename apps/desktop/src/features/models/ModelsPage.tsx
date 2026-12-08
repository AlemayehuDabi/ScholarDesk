import { Cpu, Download, FolderOpen, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Card, ProgressBar } from "@/components/ui";
import { api } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { pickFile } from "@/lib/platform";
import { useCatalog, useEngine, useHardware, useInstalled, useRefreshModels, startImport, startJob } from "./hooks";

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
    <div className="mx-auto max-w-4xl space-y-6 p-8">
      <header>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted">{t("subtitle")}</p>
      </header>

      <Card className="flex flex-wrap items-center gap-6">
        <Cpu className="size-8 text-accent" aria-hidden />
        <div>
          <div className="font-medium">{t("yourComputer")}</div>
          {h && (
            <div className="text-sm text-muted">
              {t("ram", { free: h.free_ram_gb, total: h.total_ram_gb })} ·{" "}
              {h.gpus.length ? h.gpus.map((g) => g.name).join(", ") : t("noGpu")}
            </div>
          )}
        </div>
        {h && <Badge className="ms-auto">{t(`tier.${h.tier}`)}</Badge>}
        <div className="w-full text-sm" role="status">
          {engine.data?.found ? t("engineReady") : <span className="text-danger">{t("engineMissing")}</span>}
        </div>
      </Card>

      {running && (
        <Card role="status" aria-live="polite">
          <div className="mb-2 text-sm">{job.state.message || t("downloading")}</div>
          <ProgressBar value={job.state.progress} label={t("downloading")} />
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => void job.cancel()}>
            {t("stop", { ns: "chat" })}
          </Button>
        </Card>
      )}
      {job.state.status === "error" && (
        <Card className="border-danger text-danger" role="alert">{t("failed", { error: job.state.error })}</Card>
      )}

      <section aria-labelledby="installed-h">
        <h2 id="installed-h" className="mb-3 text-lg font-medium">{t("installedTitle")}</h2>
        {installed.data?.length ? (
          <ul className="space-y-2">
            {installed.data.map((m) => (
              <li key={m.id}>
                <Card className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{m.name}</div>
                    {m.size_bytes > 0 && <div className="text-xs text-muted">{t("size", { gb: (m.size_bytes / 1024 ** 3).toFixed(1) })}</div>}
                  </div>
                  {m.active ? (
                    <Badge className="border-accent text-accent">{t("active")}</Badge>
                  ) : (
                    <Button size="sm" disabled={running} onClick={() => void act(m.id, "activate")}>{t("use")}</Button>
                  )}
                  {m.backend === "llama-server" && (
                    <Button variant="ghost" size="icon" aria-label={`${t("delete")} ${m.name}`} disabled={m.active || running} onClick={() => void remove(m.id)}>
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t("empty")}</p>
        )}
      </section>

      <section aria-labelledby="catalog-h">
        <h2 id="catalog-h" className="mb-3 text-lg font-medium">{t("catalogTitle")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {catalog.data?.map((m) => (
            <Card key={m.id} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span className="font-medium">{m.name}</span>
                {m.recommended && <Badge className="border-accent text-accent">{t("recommended")}</Badge>}
              </div>
              <div className="text-xs text-muted">
                {t("size", { gb: m.size_gb.toFixed(1) })} · {t("license")}: {m.license}
              </div>
              <p className="flex-1 text-sm text-muted">{m.notes}</p>
              {!m.fits && !m.installed && <p className="text-xs text-danger">{t("needsMemory")}</p>}
              <div>
                {m.installed ? (
                  <Badge>{m.active ? t("active") : t("installed")}</Badge>
                ) : (
                  <Button size="sm" disabled={running} onClick={() => void act(m.id, "download")}>
                    <Download className="size-4" aria-hidden /> {busyId === m.id && running ? t("downloading") : t("download")}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      </section>

      <Card>
        <h2 className="mb-1 text-lg font-medium">{t("importTitle")}</h2>
        <p className="mb-3 text-sm text-muted">{t("importHelp")}</p>
        <div className="flex gap-2">
          <input
            aria-label={t("importPath")} placeholder={t("importPath")} value={path} onChange={(e) => setPath(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-border bg-bg px-3 py-2 text-sm"
          />
          <Button variant="secondary" onClick={() => void browse()}><FolderOpen className="size-4" aria-hidden />{t("browse")}</Button>
          <Button disabled={!path.trim() || running} onClick={() => void doImport()}>{t("importButton")}</Button>
        </div>
      </Card>
    </div>
  );
}
