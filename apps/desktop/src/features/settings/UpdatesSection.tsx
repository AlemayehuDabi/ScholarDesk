import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

interface Result { current: string; latest: string; available: boolean; notes: string; url: string }

/** Manual, opt-in update check. Nothing is downloaded or installed automatically. */
export function UpdatesSection() {
  const { t } = useTranslation("vault");
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true); setError(null); setRes(null);
    const r = await (await api()).POST("/api/v1/system/update-check");
    setBusy(false);
    if (r.error !== undefined) setError(String((r.error as { detail?: unknown }).detail ?? "")); else setRes(r.data as unknown as Result);
  };
  return (
    <section aria-label={t("updatesTitle")} className="space-y-2 rounded-lg border border-border bg-surface p-4">
      <h2 className="font-semibold">{t("updatesTitle")}</h2>
      <p className="text-sm text-muted">{t("updatesHelp")}</p>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void check()}>{t("updatesCheck")}</Button>
      {res && (res.available ? (
        <p role="status" className="text-sm">{t("updatesNew", { version: res.latest, current: res.current })} {res.url && <a href={res.url} target="_blank" rel="noreferrer" className="text-accent underline">{t("updatesOpen")}</a>}</p>
      ) : <p role="status" className="text-sm text-muted">{t("updatesLatest", { version: res.current })}</p>)}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}
