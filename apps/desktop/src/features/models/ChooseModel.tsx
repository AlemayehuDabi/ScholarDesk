import { Cpu } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { startJob, useEngine, useInstalled, useRefreshModels } from "./hooks";

/** The model that writes: whether there is one, and a way to start one of the installed models on the spot. */
export function useModel() {
  const engine = useEngine(), installed = useInstalled(), refresh = useRefreshModels(), job = useJob();
  const [starting, setStarting] = useState(false);
  const none = !!engine.data && !engine.data.model_id && !engine.data.running;
  return {
    /** Nothing can be written now. */
    none,
    /** ...but a model is on its way. */
    loading: none && (starting || !!engine.data?.loading),
    error: starting ? null : job.state.error,
    installed: installed.data ?? [],
    use: async (id: string) => {
      setStarting(true);
      try { await job.run(() => startJob("/api/v1/models/activate", id)); await refresh(); } finally { setStarting(false); }
    },
  };
}
export type Model = ReturnType<typeof useModel>;

/** "Choose a model": the installed ones in a menu, so the page stays; the Models page when there are none. */
export function ChooseModel({ model, large = false }: { model: Model; large?: boolean }) {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  if (model.installed.length === 0) return <Button size={large ? "lg" : "sm"} onClick={() => navigate("/models")}>{t("assistant.chooseModel")}</Button>;
  return (
    <ToolMenu
      label={t("assistant.chooseModel")} value={t("assistant.chooseModel")}
      className={cn("rounded-control bg-accent font-medium text-accent-contrast hover:bg-accent-hover hover:text-accent-contrast data-[state=open]:bg-accent-hover [&_svg]:text-current", large ? "h-10 px-5 text-[15px]" : "h-7 px-3")}
      items={[...model.installed.map((m) => ({ key: m.id, label: m.name, onSelect: () => void model.use(m.id) })), null, { key: "more", label: t("assistant.moreModels"), onSelect: () => navigate("/models") }]}
    />
  );
}

/** Why nothing can be written yet, and what to do about it. Nothing at all when a model is ready. */
export function ModelNotice({ model, text, className, children }: { model: Model; /** What to say when there is no model. */ text: string; className?: string; children?: ReactNode }) {
  const { t } = useTranslation("create");
  if (!model.none) return null;
  return (
    <div role="status" className={cn("flex items-start gap-2.5 rounded-[10px] bg-brass-wash p-3 text-[13px] leading-[19px]", className)}>
      <Cpu aria-hidden className="mt-px size-4 shrink-0 text-brass-ink" />
      <div className="min-w-0 flex-1 space-y-2">
        <p>{model.loading ? t("assistant.modelLoading") : text}</p>
        {model.error && !model.loading && <p className="text-danger [overflow-wrap:anywhere]">{t("assistant.modelFailed", { error: model.error })}</p>}
        {!model.loading && children}
      </div>
    </div>
  );
}
