import { GraduationCap } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button, Card } from "@/components/ui";
import { useScopeOptions } from "./hooks";
import { ScopePicker } from "./ScopePicker";

export function Tutor() {
  const { t } = useTranslation("study");
  const navigate = useNavigate();
  const scope = useScopeOptions();
  const [key, setKey] = useState("all");
  return (
    <Card className="max-w-xl space-y-5 p-6">
      <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-brass-wash text-brass-ink"><GraduationCap className="size-[18px]" aria-hidden /></span><h2 className="title-serif text-[1.3rem]">{t("tutor.title")}</h2></div>
      <p className="read text-[1.05rem] leading-relaxed text-text-2">{t("tutor.body")}</p>
      {scope.loaded && !scope.hasDocs ? <p className="text-sm text-muted">{t("scope.none")}</p> : <ScopePicker value={key} onChange={setKey} options={scope} />}
      <Button onClick={() => navigate(key.startsWith("doc:") ? `/chat?mode=tutor&doc=${key.slice(4)}` : key.startsWith("col:") ? `/chat?mode=tutor&collection=${key.slice(4)}` : "/chat?mode=tutor")}>{t("tutor.start")}</Button>
    </Card>
  );
}
