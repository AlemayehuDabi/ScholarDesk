import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { Done, keepFocus, Problem, Rows, Section, Setting } from "./parts";
import { reason } from "./saving";

interface Result { current: string; latest: string; available: boolean; url: string }

/** Looks for a newer version when asked to. Nothing is downloaded or installed by itself. */
export function UpdatesSection() {
  const { t } = useTranslation(["settings", "common"]);
  const version = useQuery({ queryKey: ["health"], retry: false, queryFn: async () => unwrap(await (await api()).GET("/api/v1/health")) }).data?.version;
  const [found, setFound] = useState<Result | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true); setError(""); setFound(null);
    try { setFound(unwrap(await (await api()).POST("/api/v1/system/update-check")) as unknown as Result); } catch (e) { setError(reason(e, t)); }
    setBusy(false);
  };
  return (
    <Section title={t("updates.title")} intro={t("updates.help")}>
      <Rows>
        <Setting name={version ? `ScholarDesk ${version}` : "ScholarDesk"} sub={t("updates.what")}
          note={found ? (!found.available ? <Done className="mt-3">{t("updates.latest")}</Done> : (
            <p role="status" className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[0.875rem] font-medium leading-normal">
              {t("updates.new", { version: found.latest })}
              {found.url && <a href={found.url} target="_blank" rel="noreferrer" className="underline decoration-border-strong underline-offset-[3px] hover:decoration-current">{t("updates.open")}</a>}
            </p>
          )) : error && <Problem className="mt-2">{error}</Problem>}>
          <Button variant="secondary" disabled={busy} onClick={() => keepFocus(check())}>{t(busy ? "updates.checking" : "updates.check")}</Button>
        </Setting>
      </Rows>
    </Section>
  );
}
