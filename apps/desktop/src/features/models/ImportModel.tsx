import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, inputClass } from "@/components/fields";
import { Window, Working } from "@/components/page";
import { Button } from "@/components/ui";
import { isTauri } from "@/lib/backend";
import { cn } from "@/lib/cn";
import { pickFile } from "@/lib/platform";
import { importModel, stopModelJob, useModelJobs } from "./jobs";
import { errorText, jobStep } from "./say";

/** A model file from a USB stick or another computer: which file, and what to call it. Closing the window does not
 *  stop the copying; the page goes on showing it. */
export function ImportModel({ onClose, refresh }: { onClose: () => void; refresh: () => unknown }) {
  const { t, i18n } = useTranslation(["models", "common"]);
  const { job, trouble } = useModelJobs();
  const [path, setPath] = useState(""), [name, setName] = useState("");
  const copying = job?.kind === "import" ? job : null;
  const error = !copying && trouble?.kind === "import" ? trouble : null;
  const stem = path.trim().split(/[\\/]/).pop()?.replace(/\.gguf$/i, "") ?? "";

  const choose = async () => { const picked = await pickFile(["gguf"]); if (picked) setPath(picked); };
  // a failure read here does not follow the person onto the page
  const close = () => { if (error) useModelJobs.setState({ trouble: null }); onClose(); };
  const run = async () => { if (path.trim() && !job && (await importModel(path.trim(), name.trim(), refresh))) onClose(); };

  return (
    <Window title={t("importTitle")} onClose={close} foot={(
      <>
        <Button variant="secondary" onClick={close}>{t(copying ? "common:actions.close" : "common:actions.cancel")}</Button>
        {!copying && <Button type="submit" form="import-model" disabled={!path.trim() || !!job}>{t("importButton")}</Button>}
      </>
    )}>
      <form id="import-model" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <p className="text-[0.875rem] leading-[1.3125rem] text-text-2">{t("importHelp")}</p>
        <Field label={t("importPath")}>
          {(ids) => (
            <div className="flex gap-2">
              <input {...ids} dir="ltr" autoComplete="off" spellCheck={false} value={path} disabled={!!copying} onChange={(e) => setPath(e.target.value)} placeholder="/media/usb/model.gguf" className={cn(inputClass, "flex-1")} />
              {isTauri() && <Button variant="secondary" className="h-9" disabled={!!copying} onClick={() => void choose()}>{t("browse")}</Button>}
            </div>
          )}
        </Field>
        <Field label={t("importName")} help={t("importNameHelp")}>
          {(ids) => <input {...ids} dir="auto" autoComplete="off" maxLength={80} value={name} disabled={!!copying} onChange={(e) => setName(e.target.value)} placeholder={stem} className={inputClass} />}
        </Field>
        {copying && <Working label={jobStep(copying.message, t, i18n.language) ?? t("copying")} value={copying.progress} onStop={copying.stopping ? undefined : () => void stopModelJob()} />}
        {job && !copying && <p role="status" className="text-[0.8125rem] text-muted">{t("importWait")}</p>}
        {error && <p role={error.error ? "alert" : "status"} className={cn("text-[0.8125rem] leading-5 [overflow-wrap:anywhere]", error.error ? "text-danger" : "text-muted")}>{error.error ? errorText(error.error, t) : t("stoppedImport")}</p>}
      </form>
    </Window>
  );
}
