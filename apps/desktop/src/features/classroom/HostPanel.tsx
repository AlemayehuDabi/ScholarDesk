import { Select } from "@/components/Select";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { fieldClass } from "../settings/parts";
import { useClassroom } from "./hooks";

/** Teacher side: share this computer's model with the class, see who is connected and how busy it is. */
export function HostPanel() {
  const { t } = useTranslation("classroom");
  const qc = useQueryClient();
  const status = useClassroom();
  const [name, setName] = useState("");
  const [concurrency, setConcurrency] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const host = status.data?.host;
  const refresh = () => qc.invalidateQueries({ queryKey: ["classroom"] });
  const call = async (run: () => Promise<{ error?: unknown; response: Response }>) => {
    setError(null);
    const res = await run();
    if (res.error !== undefined) setError(String((res.error as { detail?: unknown }).detail ?? ""));
    await refresh();
  };
  const start = () => call(async () => (await api()).POST("/api/v1/classroom/host/start", { body: { name: name.trim() || null, port: 8766, concurrency } }));
  const stop = () => call(async () => (await api()).POST("/api/v1/classroom/host/stop"));
  const rotate = () => call(async () => (await api()).POST("/api/v1/classroom/host/rotate-code"));
  const kick = (id: string) => call(async () => (await api()).DELETE("/api/v1/classroom/host/students/{student_id}", { params: { path: { student_id: id } } }));

  if (!host) return null;
  if (!host.running) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted">{t("hostHelp")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm"><span className="mb-1 block font-medium">{t("className")}</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("classNamePlaceholder")} className={fieldClass} /></label>
          <label className="text-sm"><span className="mb-1 block font-medium">{t("concurrency")}</span>
            <Select
              value={String(concurrency)} onChange={(n) => setConcurrency(Number(n))}
              options={[1, 2, 3, 4, 6, 8].map((n) => ({ value: String(n), label: t("atOnce", { count: n }) }))}
            /></label>
          <Button onClick={() => void start()}>{t("hostStart")}</Button>
        </div>
        <p className="text-[13px] text-muted">{t("concurrencyHelp")}</p>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div role="status" className="space-y-2 rounded-xl border border-brass-rule bg-brass-wash p-5 text-center">
        <p className="text-sm text-muted">{t("shareCode", { name: host.name })}</p>
        <p className="title-serif text-5xl font-medium tracking-[0.3em] text-text tabular-nums" dir="ltr" aria-label={t("codeLabel", { code: host.code.split("").join(" ") })}>{host.code}</p>
        <p className="text-sm" dir="ltr">{host.addresses.length ? host.addresses.join("   ") : t("noAddress", { port: host.port })}</p>
        <p className="text-xs text-muted">{t("hostModel", { model: host.model })}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm" aria-label={t("queue")} role="group">
        <Badge tone="brass">{t("running", { count: host.active })}</Badge><Badge>{t("waiting", { count: host.waiting })}</Badge><Badge>{t("served", { count: host.served })}</Badge>
      </div>
      <section aria-label={t("students")} className="space-y-2">
        <h3 className="text-sm font-medium">{t("students")} ({host.students.length})</h3>
        {host.students.length === 0 ? <p className="text-sm text-muted">{t("noStudents")}</p> : (
          <ul className="space-y-1">
            {host.students.map((s) => (
              <li key={s.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                <span className="text-xs text-muted">{s.inflight > 0 ? t("working") : t("idle", { seconds: s.idleSeconds })} · {t("requests", { count: s.requests })}</span>
                <Button size="sm" variant="ghost" aria-label={t("remove", { name: s.name })} onClick={() => void kick(s.id)}>{t("removeShort")}</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => void rotate()}>{t("newCode")}</Button>
        <Button size="sm" variant="secondary" onClick={() => void stop()}>{t("hostStop")}</Button>
      </div>
      <p className="text-[13px] text-muted">{t("hostPrivacy")}</p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
