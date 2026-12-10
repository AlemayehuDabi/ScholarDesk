import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, ProgressBar } from "@/components/ui";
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-bg p-6" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <Card className="w-full max-w-xl space-y-5 p-8">
        <div className="text-xs text-muted">{t("step", { n: step + 1, total: TOTAL })}</div>

        {step === 0 && (
          <>
            <h1 id="onb-title" className="text-2xl font-semibold">{t("welcome")}</h1>
            <p className="text-muted">{t("intro")}</p>
            <h2 className="font-medium">{t("chooseLanguage")}</h2>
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
            <h1 id="onb-title" className="text-2xl font-semibold">{t("hardwareTitle")}</h1>
            {hw.isLoading || catalog.isLoading ? (
              <p role="status">{t("checking")}</p>
            ) : (
              <div className="space-y-2">
                <p>{t("recommendNote", { ram: hw.data?.total_ram_gb })}</p>
                {recommended && <p className="font-medium">{t("recommend", { name: recommended.name, size: recommended.size_gb.toFixed(1) })}</p>}
              </div>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h1 id="onb-title" className="text-2xl font-semibold">{t("modelTitle")}</h1>
            {modelReady ? (
              <p role="status" className="text-ok">{t("modelReady")}</p>
            ) : (
              <div className="space-y-3">
                <Button className="w-full" disabled={!recommended || running} onClick={() => void downloadRecommended()}>{t("download")}</Button>
                <div className="flex gap-2">
                  <input aria-label={t("importFile")} placeholder="model.gguf" value={path} onChange={(e) => setPath(e.target.value)} className="min-w-0 flex-1 rounded-md border border-border bg-bg px-3 py-2 text-sm" />
                  <Button variant="secondary" onClick={() => void pickFile(["gguf"]).then((p) => p && setPath(p))}>…</Button>
                  <Button variant="secondary" disabled={!path.trim() || running} onClick={() => void importModel()}>{t("importFile")}</Button>
                </div>
                {classroomOn && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <Button variant="secondary" className="w-full" aria-expanded={joining} disabled={running} onClick={() => setJoining(!joining)}>{t("connectHost")}</Button>
                    {joining && <JoinPanel onJoined={() => setModelReady(true)} />}
                  </div>
                )}
              </div>
            )}
            {running && (
              <div role="status" aria-live="polite">
                <div className="mb-1 text-sm">{job.state.message || t("working")}</div>
                <ProgressBar value={job.state.progress} label={t("working")} />
              </div>
            )}
            {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{job.state.error}</p>}
          </>
        )}

        {step === 3 && (
          <>
            <h1 id="onb-title" className="text-2xl font-semibold">{t("tourTitle")}</h1>
            <ul className="list-disc space-y-2 ps-5 text-muted"><li>{t("tour1")}</li><li>{t("tour2")}</li><li>{t("tour3")}</li></ul>
          </>
        )}

        {step === 4 && (
          <>
            <h1 id="onb-title" className="text-2xl font-semibold">{t("projectTitle")}</h1>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{t("projectName")}</span>
              <input value={projectName} onChange={(e) => setProjectName(e.target.value)} className="w-full rounded-md border border-border bg-bg px-3 py-2" />
            </label>
          </>
        )}

        <div className="flex items-center justify-between pt-2">
          <Button variant="ghost" onClick={back} disabled={step === 0 || running}>{t("back")}</Button>
          <div className="flex gap-2">
            {step === 2 && !modelReady && <Button variant="ghost" onClick={next} disabled={running}>{t("skip")}</Button>}
            {step < TOTAL - 1 ? (
              <Button onClick={next} disabled={running}>{t("continue")}</Button>
            ) : (
              <Button onClick={() => finish.mutate()} disabled={finish.isPending}>{t("finish")}</Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
