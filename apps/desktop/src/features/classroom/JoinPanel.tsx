import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { useClassroom, type FoundHost } from "./hooks";

const PORT = 8766;

/** Student side: find the teacher's computer (or type its address), enter the code, use the host's model. */
export function JoinPanel({ onJoined }: { onJoined?: () => void }) {
  const { t } = useTranslation("classroom");
  const qc = useQueryClient();
  const status = useClassroom();
  const find = useJob();
  const [host, setHost] = useState("");
  const [port, setPort] = useState(String(PORT));
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const found = (find.state.result as { hosts?: FoundHost[] } | null)?.hosts;
  const client = status.data?.client;

  const search = () => void find.run(async () => unwrap(await (await api()).POST("/api/v1/classroom/discover")).jobId);
  const connect = async () => {
    setBusy(true); setError(null);
    const res = await (await api()).POST("/api/v1/classroom/join", { body: { host: host.trim(), port: Number(port) || PORT, code: code.trim(), name: name.trim() || t("defaultName") } });
    setBusy(false);
    if (res.error !== undefined) { setError(String((res.error as { detail?: unknown }).detail ?? t("failed"))); return; }
    setCode("");
    await qc.invalidateQueries({ queryKey: ["classroom"] });
    await qc.invalidateQueries({ queryKey: ["models"] });
    onJoined?.();
  };
  const leave = async () => {
    await (await api()).POST("/api/v1/classroom/leave");
    await qc.invalidateQueries({ queryKey: ["classroom"] });
    await qc.invalidateQueries({ queryKey: ["models"] });
  };

  if (client?.connected) {
    return (
      <div role="status" className="space-y-2 rounded-lg border border-ok bg-ok/10 p-3 text-sm">
        <p className="font-medium">{t("connectedTo", { name: client.hostName ?? client.url })}</p>
        {client.model && <p className="text-muted">{t("hostModel", { model: client.model })}</p>}
        <Button size="sm" variant="secondary" onClick={() => void leave()}>{t("leave")}</Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">{t("privacy")}</p>
      {client?.saved && <p role="note" className="text-sm text-muted">{t("savedHost", { name: client.hostName ?? client.url })}</p>}
      <div className="space-y-2">
        <Button size="sm" variant="secondary" disabled={find.state.status === "running"} onClick={search}>{find.state.status === "running" ? t("searching") : t("find")}</Button>
        {found && (found.length === 0 ? <p role="status" className="text-sm text-muted">{t("noneFound")}</p> : (
          <ul aria-label={t("found")} className="space-y-1">
            {found.map((h) => (
              <li key={`${h.host}:${h.port}`}><button type="button" onClick={() => { setHost(h.host); setPort(String(h.port)); }} className="w-full rounded border border-border px-3 py-2 text-start hover:bg-surface-2">
                <span className="font-medium">{h.name}</span> <span className="text-xs text-muted">{h.host}:{h.port}{h.model ? ` · ${h.model}` : ""}</span></button></li>
            ))}
          </ul>
        ))}
      </div>
      <form className="grid gap-2 sm:grid-cols-[1fr_6rem]" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
        <label className="text-sm"><span className="mb-1 block font-medium">{t("address")}</span><input value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.20" dir="ltr" className="w-full rounded-md border border-border bg-bg px-2 py-2" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">{t("port")}</span><input value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" dir="ltr" className="w-full rounded-md border border-border bg-bg px-2 py-2" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">{t("code")}</span><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" maxLength={12} dir="ltr" className="w-full rounded-md border border-border bg-bg px-2 py-2 font-mono tracking-widest" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">{t("yourName")}</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("defaultName")} className="w-full rounded-md border border-border bg-bg px-2 py-2" /></label>
        <div className="sm:col-span-2"><Button type="submit" disabled={busy || !host.trim() || code.trim().length < 3}>{t("connect")}</Button></div>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
