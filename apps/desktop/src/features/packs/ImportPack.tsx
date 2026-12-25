import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, inputClass } from "@/components/fields";
import { Window, Working } from "@/components/page";
import { Button } from "@/components/ui";
import { errorText, jobStep } from "@/features/models/say";
import { isTauri } from "@/lib/backend";
import { cn } from "@/lib/cn";
import { pickFile } from "@/lib/platform";
import { forget, importPack, usePackJobs } from "./jobs";

/** A .zim file from a USB stick or another computer. Closing the window does not stop the copying; the page goes on
 *  showing it. */
export function ImportPack({ onClose, refresh }: { onClose: () => void; refresh: () => unknown }) {
  const { t, i18n } = useTranslation(["packs", "models", "common"]);
  const copying = usePackJobs((s) => s.jobs.import), error = usePackJobs((s) => s.errors.import);
  const [path, setPath] = useState("");

  // a failure read here does not follow the person onto the page
  const close = () => { if (!copying) forget("import"); onClose(); };
  const run = async (file: string) => { if (file && !copying && (await importPack(file, refresh))) onClose(); };
  // a file picked in the system's own window needs no second button
  const choose = async () => { const picked = await pickFile(["zim"]); if (picked) { setPath(picked); await run(picked); } };

  return (
    <Window title={t("import")} onClose={close} foot={(
      <>
        <Button variant="secondary" onClick={close}>{t(copying ? "common:actions.close" : "common:actions.cancel")}</Button>
        {!copying && <Button type="submit" form="import-pack" disabled={!path.trim()}>{t("importRun")}</Button>}
      </>
    )}>
      <form id="import-pack" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run(path.trim()); }}>
        <p className="text-[0.875rem] leading-[1.3125rem] text-text-2">{t("importHelp")}</p>
        <Field label={t("pathLabel")}>
          {(ids) => (
            <div className="flex gap-2">
              <input {...ids} dir="ltr" autoComplete="off" spellCheck={false} value={path} disabled={!!copying} onChange={(e) => setPath(e.target.value)} placeholder="/media/usb/wikipedia.zim" className={cn(inputClass, "flex-1")} />
              {isTauri() && <Button variant="secondary" className="h-9" disabled={!!copying} onClick={() => void choose()}>{t("models:browse")}</Button>}
            </div>
          )}
        </Field>
        {copying && <Working label={jobStep(copying.message, t, i18n.language, 1000) ?? t("importing")} value={copying.progress} />}
        {!copying && error && <p role="alert" className="text-[0.8125rem] leading-5 text-danger [overflow-wrap:anywhere]">{errorText(error, t)}</p>}
      </form>
    </Window>
  );
}
