import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Failed, Page } from "@/components/page";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { cn } from "@/lib/cn";
import { useMaterial } from "./quiz";
import { ScopePicker } from "./ScopePicker";
import { StudyBar } from "./StudyBar";

/** What the tutor does, what to study, start. The session itself is a chat, so it is set out like a new one:
 *  the same column, the same heading, the material where the chat names it and the button where it sends. */
export function Tutor() {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), material = useMaterial(), model = useModel();
  const [key, setKey] = useState("all");
  const at = key.startsWith("doc:") ? `&doc=${key.slice(4)}` : key.startsWith("col:") ? `&collection=${key.slice(4)}` : "";
  // With nothing to read, a document comes first; a session can still be started.
  const start = model.none && !model.loading
    ? <span className={cn("shrink-0 [&_button]:h-9 [&_button]:px-4 [&_button]:text-[0.875rem]", material.bare && "[&_button]:bg-fill [&_button]:text-text [&_button:hover]:bg-fill-strong")}><ChooseModel model={model} /></span>
    : <Button variant={material.bare ? "secondary" : "primary"} className="h-9 shrink-0 px-4" onClick={() => navigate(`/chat?mode=tutor${at}`)}>{t("tutor.start")}</Button>;
  return (
    <Page flush bar={<StudyBar />}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-[47rem] flex-col justify-center px-5 pb-[clamp(1rem,16vh-5rem,9vh)] pt-[clamp(1.25rem,4vh,2rem)]">
          <h2 className="title-serif text-[1.9375rem] leading-[2.375rem] max-[1099px]:text-[1.6875rem] max-[1099px]:leading-[2.0625rem]">{t("tutor.title")}</h2>
          <p className="mt-2 max-w-[62ch] text-[0.9375rem] leading-[1.4375rem] text-text-2">{t("tutor.body")}</p>
          <div className="mt-6 border-t border-border pt-5">
            {material.failed && <div className="mb-4"><Failed onRetry={material.retry} /></div>}
            {material.bare ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <p className="min-w-[14rem] flex-1 text-[0.875rem] leading-[1.3125rem] text-text-2">{t(material.busy ? "tutor.busy" : "tutor.noDocs")}</p>
                <Button variant={material.busy ? "secondary" : "primary"} className="h-9 shrink-0 px-4" onClick={() => navigate("/library")}>{t("scope.openLibrary")}</Button>
                {start}
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[14rem] flex-1"><ScopePicker value={key} onChange={setKey} options={material} /></div>
                {start}
              </div>
            )}
            <ModelNotice model={model} text={t("tutor.noModel")} className="mt-4" />
          </div>
        </div>
      </div>
    </Page>
  );
}
