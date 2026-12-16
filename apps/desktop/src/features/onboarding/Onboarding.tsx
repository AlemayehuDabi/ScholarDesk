import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Download, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button, ProgressBar } from "@/components/ui";
import { cn } from "@/lib/cn";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { LANGUAGES, setLanguage, type Language } from "@/lib/i18n";
import { JoinPanel } from "@/features/classroom/JoinPanel";
import { pickFile } from "@/lib/platform";
import { useUi } from "@/stores/ui";
import { startImport, startJob, useCatalog, useHardware } from "../models/hooks";

const LANGUAGE_NAMES: Record<Language, string> = { en: "English", fr: "Français", ar: "العربية" };
const TOTAL = 5;

/** First-launch flow (PRODUCT.md Flow A): language → hardware → model → tour → first project. */
export function Onboarding({ onFinished }: { onFinished: () => void }) {
  const { t } = useTranslation("onboarding");
  const { language, setLanguage: storeLanguage } = useUi();
  const hw = useHardware();
  const catalog = useCatalog();
  const job = useJob();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [projectName, setProjectName] = useState(t("projectDefault"));
  const [path, setPath] = useState("");
  const [modelReady, setModelReady] = useState(false);
  const [joining, setJoining] = useState(false);
  const settings = useQuery({ queryKey: ["settings"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")) });
  const classroomOn = settings.data?.feature_flags?.classroom !== false;

  const recommended = catalog.data?.find((m) => m.recommended);
  const running = job.state.status === "running";

  const pickLanguage = (l: Language) => {
    storeLanguage(l);
    void setLanguage(l);
    void (async () => {
      const c = await api();
      const current = unwrap(await c.GET("/api/v1/settings"));
      await c.PUT("/api/v1/settings", { body: { ...current, language: l, ui_language_confirmed: true } });
    })();
  };

  const downloadRecommended = async () => {
    if (!recommended) return;
    const dl = await job.run(() => startJob("/api/v1/models/download", recommended.id));
    if (dl.status !== "done") return;
    const act = await job.run(() => startJob("/api/v1/models/activate", recommended.id));
    if (act.status === "done") setModelReady(true);
  };
  const importModel = async () => {
    const imp = await job.run(() => startImport(path.trim()));
    if (imp.status !== "done") return;
    const id = (imp.result as { modelId: string }).modelId;
    const act = await job.run(() => startJob("/api/v1/models/activate", id));
    if (act.status === "done") setModelReady(true);
  };

  const finish = useMutation({
    mutationFn: async () => {
      const c = await api();
      if (projectName.trim()) await c.POST("/api/v1/projects", { body: { name: projectName.trim() } });
      const current = unwrap(await c.GET("/api/v1/settings"));
      await c.PUT("/api/v1/settings", { body: { ...current, onboarding_done: true } });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["settings"] });
      onFinished();
    },
  });

  const next = () => setStep((s) => Math.min(TOTAL - 1, s + 1));
  const back = () => setStep((s) => Math.max(0, s - 1));

  const steps = [t("chooseLanguage"), t("hardwareTitle"), t("modelTitle"), t("tourTitle"), t("projectTitle")];
  const title = "title-serif mb-3 text-[2rem] font-normal leading-tight";
  const field = "h-10 rounded-lg border border-border-strong bg-surface px-3 text-sm";
  return (
    <div className="fixed inset-0 z-50 flex overflow-y-auto bg-bg" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <aside className="spine relative hidden w-[380px] shrink-0 flex-col justify-between bg-binding p-9 text-binding-text md:flex">
        <div>
          <div className="flex items-center gap-2.5 text-[#f2f5f3]">
            <BrandMark />
            <span className="title-serif text-[1.45rem]">{t("app.name", { ns: "common" })}</span>
          </div>
          <p className="title-serif mt-12 max-w-[22ch] text-[1.6rem] leading-snug text-[#f2f5f3]">{t("app.tagline", { ns: "common" })}</p>
        </div>
        <ol className="space-y-4" aria-label={t("step", { n: step + 1, total: TOTAL })}>
          {steps.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-3 text-[15px]", i === step ? "font-medium text-binding-text" : "text-binding-muted")}>
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs tabular-nums", i === step ? "bg-brass text-[#17130a]" : i < step ? "bg-binding-active text-binding-text" : "border border-binding-rule")}>
                {i < step ? <Check className="size-3.5" aria-hidden /> : i + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>
        <p className="flex items-center gap-2 border-t border-binding-rule pt-5 text-[13px] text-binding-muted">
          <ShieldCheck className="size-4 shrink-0" aria-hidden />{t("status.private", { ns: "common" })}
        </p>
      </aside>

      <div className="flex min-w-0 flex-1 items-center justify-center p-8">
        <div className="w-full max-w-[608px] space-y-5">
          <div className="text-[13px] text-muted">{t("step", { n: step + 1, total: TOTAL })}</div>

          {step === 0 && (
            <>
              <h1 id="onb-title" className={title}>{t("welcome")}</h1>
              <p className="max-w-[56ch] text-[15px] text-muted">{t("intro")}</p>
              <h2 className="pt-2 font-medium">{t("chooseLanguage")}</h2>
              <div className="flex gap-2" role="radiogroup" aria-label={t("chooseLanguage")}>
                {LANGUAGES.map((l) => (
                  <Button key={l} role="radio" aria-checked={language === l} variant={language === l ? "primary" : "secondary"} onClick={() => pickLanguage(l)}>
                    {LANGUAGE_NAMES[l]}
                  </Button>
                ))}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h1 id="onb-title" className={title}>{t("hardwareTitle")}</h1>
              {hw.isLoading || catalog.isLoading ? (
                <p role="status" className="text-muted">{t("checking")}</p>
              ) : (
                <div className="flex items-start gap-5 rounded-xl border border-border bg-surface p-6">
                  {hw.data && (
                    <div className="grid min-w-20 place-items-center rounded-lg bg-surface-2 px-3 py-3">
                      <b className="title-serif text-[1.9rem] font-normal leading-none tabular-nums">{Math.round(hw.data.total_ram_gb)}</b>
                      <span className="mt-1 text-xs text-muted">GB</span>
                    </div>
                  )}
                  <div className="space-y-2">
                    <p className="text-[15px]">{t("recommendNote", { ram: hw.data?.total_ram_gb })}</p>
                    {recommended && <p className="read text-[1.1rem] font-medium">{t("recommend", { name: recommended.name, size: recommended.size_gb.toFixed(1) })}</p>}
                  </div>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <h1 id="onb-title" className={title}>{t("modelTitle")}</h1>
              {modelReady ? (
                <p role="status" className="rounded-xl bg-ok-wash px-4 py-3 font-medium text-ok">{t("modelReady")}</p>
              ) : (
                <div className="space-y-3">
                  <Button size="lg" className="w-full" disabled={!recommended || running} onClick={() => void downloadRecommended()}>
                    <Download aria-hidden />{t("download")}
                  </Button>
                  <div className="flex gap-2">
                    <input aria-label={t("importFile")} placeholder="model.gguf" value={path} onChange={(e) => setPath(e.target.value)} dir="ltr" className={cn(field, "min-w-0 flex-1")} />
                    <Button variant="secondary" className="h-10" onClick={() => void pickFile(["gguf"]).then((p) => p && setPath(p))}>…</Button>
                    <Button variant="secondary" className="h-10" disabled={!path.trim() || running} onClick={() => void importModel()}>{t("importFile")}</Button>
                  </div>
                  {classroomOn && (
                    <div className="space-y-2 border-t border-border pt-4">
                      <Button variant="secondary" className="w-full" aria-expanded={joining} disabled={running} onClick={() => setJoining(!joining)}>{t("connectHost")}</Button>
                      {joining && <JoinPanel onJoined={() => setModelReady(true)} />}
                    </div>
                  )}
                </div>
              )}
              {running && (
                <div role="status" aria-live="polite">
                  <div className="mb-1.5 text-sm">{job.state.message || t("working")}</div>
                  <ProgressBar value={job.state.progress} label={t("working")} />
                </div>
              )}
              {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{job.state.error}</p>}
            </>
          )}

          {step === 3 && (
            <>
              <h1 id="onb-title" className={title}>{t("tourTitle")}</h1>
              <ul className="space-y-3">
                {[t("tour1"), t("tour2"), t("tour3")].map((line) => (
                  <li key={line} className="flex gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-[15px] text-text-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-brass-ink" aria-hidden />{line}
                  </li>
                ))}
              </ul>
            </>
          )}

          {step === 4 && (
            <>
              <h1 id="onb-title" className={title}>{t("projectTitle")}</h1>
              <label className="block text-sm">
                <span className="mb-1.5 block font-medium">{t("projectName")}</span>
                <input value={projectName} onChange={(e) => setProjectName(e.target.value)} className={cn(field, "w-full")} />
              </label>
            </>
          )}

          <div className="flex items-center justify-between pt-4">
            <Button variant="secondary" onClick={back} disabled={step === 0 || running}>{t("back")}</Button>
            <div className="flex gap-2">
              {step === 2 && !modelReady && <Button variant="ghost" onClick={next} disabled={running}>{t("skip")}</Button>}
              {step < TOTAL - 1 ? (
                <Button onClick={next} disabled={running}>{t("continue")}</Button>
              ) : (
                <Button onClick={() => finish.mutate()} disabled={finish.isPending}>{t("finish")}</Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
