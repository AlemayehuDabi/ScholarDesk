import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Download, HardDrive, Users, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Field, inputClass } from "@/components/fields";
import { Failed, Loading, Working } from "@/components/page";
import { Button } from "@/components/ui";
import { JoinPanel } from "@/features/classroom/JoinPanel";
import { api, unwrap } from "@/lib/api";
import { isTauri } from "@/lib/backend";
import { cn } from "@/lib/cn";
import { useJob, type JobState } from "@/lib/jobs";
import { pickFile } from "@/lib/platform";
import { startImport, startJob } from "../models/hooks";
import { diskSize, errorText, jobStep, num } from "../models/say";

/** Which part of the step a job belongs to, so its progress and its trouble show next to what started it. */
type From = "offer" | "file";
type Kind = "download" | "activate" | "import";


/** Everything the model step knows and does. It lives above the step, so going back keeps it, a running download too. */
export function useModelSetup() {
  const qc = useQueryClient(), job = useJob();
  const hardware = useQuery({ queryKey: ["hardware"], staleTime: 30_000, queryFn: async () => unwrap(await (await api()).GET("/api/v1/system/hardware")) });
  const catalog = useQuery({ queryKey: ["models", "catalog"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/models/catalog")) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")) });
  const [busy, setBusy] = useState<{ from: From; kind: Kind } | null>(null);
  const [trouble, setTrouble] = useState<{ from: From; error: string | null } | null>(null); // no error: the person stopped it
  const [ready, setReady] = useState<{ name?: string } | null>(null);
  const [way, setWay] = useState<"file" | "class" | null>(null);
  const [path, setPath] = useState(""), [stopping, setStopping] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const stopped = useRef(false);

  const step = async (from: From, kind: Kind, start: () => Promise<string>): Promise<JobState | null> => {
    setBusy({ from, kind });
    const end = await job.run(start);
    if (end.status === "done") return end;
    setTrouble({ from, error: stopped.current || end.status === "cancelled" ? null : end.error });
    return null;
  };
  const activate = async (from: From, id: string, name: string) => {
    if (!stopped.current && (await step(from, "activate", () => startJob("/api/v1/models/activate", id)))) setReady({ name });
  };
  const work = async (run: () => Promise<void>) => {
    stopped.current = false; setStopping(false); setTrouble(null);
    await run();
    await qc.invalidateQueries({ queryKey: ["models"] }); // a model that was downloaded but did not start is now "Use"
    setBusy(null);
  };
  // The recommendation follows the memory free at the moment. Once a model was asked for it stays on offer, or a stopped
  // or unstarted download would be swapped for another model and begin again.
  const model = catalog.data?.find((m) => m.id === asked) ?? catalog.data?.find((m) => m.recommended);

  return {
    hardware, catalog, model, job: job.state, busy, trouble, way, path, stopping, setPath,
    ready: ready ?? (model?.active ? { name: model.name } : null),
    classroom: settings.data?.feature_flags?.classroom !== false,
    toggle: (w: "file" | "class") => setWay((now) => (now === w ? null : w)),
    joined: () => setReady({}),
    get: () => work(async () => {
      if (!model) return;
      setAsked(model.id);
      if (!model.installed && !(await step("offer", "download", () => startJob("/api/v1/models/download", model.id)))) return;
      await activate("offer", model.id, model.name);
    }),
    useFile: () => work(async () => {
      const file = path.trim();
      const copied = await step("file", "import", () => startImport(file));
      if (copied) await activate("file", (copied.result as { modelId: string }).modelId, file.split(/[\\/]/).pop()!.replace(/\.gguf$/i, ""));
    }),
    stop: () => { stopped.current = true; setStopping(true); job.cancel().catch(() => setStopping(false)); },
  };
}
export type ModelSetup = ReturnType<typeof useModelSetup>;

const online = () => navigator.onLine;
const watchOnline = (tell: () => void) => {
  window.addEventListener("online", tell); window.addEventListener("offline", tell);
  return () => { window.removeEventListener("online", tell); window.removeEventListener("offline", tell); };
};

/** One decision: get the model this computer can run. A file and a class are the quieter ways under it. */
export function ModelStep({ setup }: { setup: ModelSetup }) {
  const { t, i18n } = useTranslation(["onboarding", "models"]);
  const connected = useSyncExternalStore(watchOnline, online);
  const { hardware, catalog, model, busy, trouble, ready } = setup, lang = i18n.language, id = useId();

  if (ready) {
    return (
      <div role="status" className="mt-6 flex items-start gap-3 border-y border-border py-5">
        <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-ok" />
        <div className="min-w-0">
          <p className="text-[0.9375rem] font-medium leading-6">{t("modelReady")}</p>
          {ready.name && <p dir="auto" className="text-[0.8125rem] leading-5 text-muted [overflow-wrap:anywhere]">{ready.name}</p>}
        </div>
      </div>
    );
  }

  const running = (from: From) => busy?.from === from && (
    <Working
      value={setup.job.progress}
      label={jobStep(setup.job.message, t, lang) ?? t(busy.kind === "download" ? "models:downloading" : busy.kind === "import" ? "models:copying" : "models:loading")}
      onStop={setup.stopping || !setup.job.jobId ? undefined : setup.stop}
    />
  );
  const wrong = (from: From) => trouble?.from === from && (trouble.error === null
    ? <p role="status" className="text-[0.8125rem] leading-5 text-muted">{t(from === "file" ? "models:stoppedImport" : "models:stopped")}</p>
    : <p role="alert" className="text-[0.8125rem] leading-5 text-danger [overflow-wrap:anywhere]">{errorText(trouble.error, t)}</p>);
  const about = model && t(`models:note.${model.id.replace(/\./g, "_")}`, { defaultValue: model.notes });
  const speaks = model?.languages ?? [];

  return (
    <>
      <p className="mt-2 text-[0.9375rem] leading-[1.4375rem] text-text-2">
        {t("modelHelp")}
        {hardware.data && model && ` ${t("computer", { ram: num(Math.round(hardware.data.total_ram_gb), lang), free: num(hardware.data.free_ram_gb, lang) })}`}
      </p>

      {/* only the list of models is needed to download one: the memory sentence is left out if it cannot be read */}
      {catalog.isPending ? <Loading label={t("checking")} rows={2} className="mt-6" />
        : catalog.isError ? <div className="mt-6"><Failed onRetry={() => { void hardware.refetch(); void catalog.refetch(); }}>{t("checkFailed")}</Failed></div>
        : model && (
          <section aria-labelledby={`${id}-model`} className="mt-5 border-y border-border py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id={`${id}-model`} dir="auto" className="title-serif min-w-0 text-[1.25rem] leading-7 [overflow-wrap:anywhere]">{model.name}</h2>
              {!model.installed && <p className="text-[0.8125rem] tabular-nums text-muted">{t("models:toDownload", { size: diskSize(model.size_bytes, lang) })}</p>}
            </div>
            {about && <p dir="auto" className="mt-1 text-[0.875rem] leading-[1.3125rem] text-text-2 [overflow-wrap:anywhere]">{about}</p>}
            {model.fits === false && <p className="mt-1 text-[0.8125rem] leading-5 text-brass-ink">{t("models:needsMemory")}</p>}
            {speaks.length > 0 && !speaks.includes(lang) && <p className="mt-1 text-[0.8125rem] leading-5 text-brass-ink">{t("models:notFor", { language: new Intl.DisplayNames([lang], { type: "language" }).of(lang) ?? lang })}</p>}
            <div data-job="offer" className="mt-3.5 space-y-2.5">
              {running("offer") || (
                <Button size="lg" disabled={!!busy} onClick={() => void setup.get()}>
                  {model.installed ? t("models:use") : <><Download aria-hidden />{t("download")}</>}
                </Button>
              )}
              {wrong("offer")}
              {busy?.from === "offer" ? <p className="text-[0.78125rem] leading-[1.125rem] text-muted">{t("whileRunning")}</p>
                : !model.installed && !trouble && <p className="text-[0.78125rem] leading-[1.125rem] text-muted">{t(connected ? "downloadOnce" : "offline")}</p>}
            </div>
          </section>
        )}

      <section aria-labelledby={`${id}-other`} className="mt-6">
        <h2 id={`${id}-other`} className="font-sans text-[0.8125rem] font-medium text-text-2">{t("otherWays")}</h2>
        <div className="mt-1.5 divide-y divide-border border-y border-border">
          <Way icon={HardDrive} title={t("importFile")} help={t("fileHelp")} open={setup.way === "file"} onToggle={() => setup.toggle("file")} disabled={!!busy}>
            <form data-job="file" className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (setup.path.trim() && !busy) void setup.useFile(); }}>
              <Field label={t("models:importPath")}>
                {(ids) => (
                  <div className="flex gap-2">
                    <input {...ids} dir="ltr" autoComplete="off" spellCheck={false} value={setup.path} disabled={!!busy} onChange={(e) => setup.setPath(e.target.value)} placeholder="/media/usb/model.gguf" className={cn(inputClass, "flex-1")} />
                    {isTauri() && <Button variant="secondary" className="h-9" disabled={!!busy} onClick={() => void pickFile(["gguf"]).then((p) => p && setup.setPath(p))}>{t("models:browse")}</Button>}
                  </div>
                )}
              </Field>
              {running("file") || <Button type="submit" variant="secondary" disabled={!setup.path.trim() || !!busy}>{t("useFile")}</Button>}
              {wrong("file")}
            </form>
          </Way>
          {setup.classroom && (
            <Way icon={Users} title={t("connectHost")} help={t("classHelp")} open={setup.way === "class"} onToggle={() => setup.toggle("class")} disabled={!!busy}>
              <JoinPanel onJoined={setup.joined} />
            </Way>
          )}
        </div>
      </section>
    </>
  );
}

/** A quieter way to a model: its name and what it needs, opening in place. */
function Way({ icon: Icon, title, help, open, onToggle, disabled, children }: { icon: LucideIcon; title: string; help: string; open: boolean; onToggle: () => void; disabled: boolean; children: ReactNode }) {
  const id = useId(), body = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) body.current?.scrollIntoView?.({ block: "nearest" }); }, [open]);
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={open ? `${id}-body` : undefined} aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`}
        disabled={disabled} onClick={onToggle} className="flex w-full items-center gap-3 px-2 py-2 text-start transition-colors enabled:hover:bg-fill disabled:opacity-50">
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span id={`${id}-title`} className="block text-[0.875rem] font-medium leading-5">{title}</span>
          <span id={`${id}-help`} className="block text-[0.78125rem] leading-[1.125rem] text-muted">{help}</span>
        </span>
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && <div ref={body} id={`${id}-body`} className="pb-4 pe-2 ps-9 pt-1">{children}</div>}
    </div>
  );
}
