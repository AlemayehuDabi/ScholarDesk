import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { useJob } from "@/lib/jobs";
import { useVaultStatus } from "./hooks";

/** Settings → Privacy: turn the encrypted vault on or off, lock now, change the passphrase, set the idle time. */
export function VaultSection() {
  const { t } = useTranslation("vault");
  const qc = useQueryClient();
  const status = useVaultStatus();
  const job = useJob();
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [old, setOld] = useState("");
  const [fresh, setFresh] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const v = status.data;
  if (!v) return null;
  const refresh = () => qc.invalidateQueries({ queryKey: ["vault"] });
  const call = async (run: () => Promise<{ error?: unknown }>, ok: string) => {
    setError(null); setMsg(null);
    const res = await run();
    if (res.error !== undefined) { setError(String((res.error as { detail?: unknown }).detail ?? "")); return false; }
    setMsg(ok); await refresh(); return true;
  };
  const enable = async () => {
    setError(null);
    const s = await job.run(async () => unwrap(await (await api()).POST("/api/v1/vault/enable", { body: { passphrase: pass, idle_minutes: 10 } })).jobId);
    if (s.status === "error") setError(s.error); else { setPass(""); setConfirm(""); setMsg(t("enabled")); await refresh(); }
  };
  const disable = async () => {
    const s = await job.run(async () => unwrap(await (await api()).POST("/api/v1/vault/disable", { body: { passphrase: old } })).jobId);
    if (s.status === "error") setError(s.error); else { setOld(""); setMsg(t("disabled")); await refresh(); }
  };
  const running = job.state.status === "running";
  return (
    <section aria-label={t("title")} className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted">{t("help")}</p>
      {!v.enabled ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (pass === confirm && pass.length >= v.minLength) void enable(); }}>
          <label className="block text-sm"><span className="mb-1 block font-medium">{t("passphrase")}</span><input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} className="w-full rounded-md border border-border bg-bg px-2 py-2" /></label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{t("confirm")}</span><input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-md border border-border bg-bg px-2 py-2" /></label>
          <p className="text-xs text-danger">{t("noRecovery")}</p>
          {pass.length > 0 && pass.length < v.minLength && <p role="note" className="text-xs text-muted">{t("tooShort", { n: v.minLength })}</p>}
          {confirm.length > 0 && pass !== confirm && <p role="note" className="text-xs text-muted">{t("mismatch")}</p>}
          <Button type="submit" disabled={running || pass.length < v.minLength || pass !== confirm}>{t("enable")}</Button>
        </form>
      ) : (
        <div className="space-y-3">
          <p role="status" className="text-sm text-ok">{t("on")}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" onClick={() => void call(async () => (await api()).POST("/api/v1/vault/lock", { body: { force: true } }), "").then(() => qc.invalidateQueries())}>{t("lockNow")}</Button>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted">{t("idle")}</span>
              <select value={v.idleMinutes} onChange={(e) => void call(async () => (await api()).POST("/api/v1/vault/idle", { body: { minutes: Number(e.target.value) } }), t("saved"))} className="rounded border border-border bg-surface px-2 py-1.5">
                {[0, 5, 10, 30, 60].map((m) => <option key={m} value={m}>{m === 0 ? t("never") : t("minutes", { count: m })}</option>)}</select></label>
          </div>
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-medium">{t("changeTitle")}</h3>
            <div className="flex flex-wrap gap-2">
              <input aria-label={t("current")} type="password" value={old} onChange={(e) => setOld(e.target.value)} placeholder={t("current")} className="rounded border border-border bg-bg px-2 py-1.5 text-sm" />
              <input aria-label={t("newPass")} type="password" value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder={t("newPass")} className="rounded border border-border bg-bg px-2 py-1.5 text-sm" />
              <Button size="sm" variant="secondary" disabled={!old || fresh.length < v.minLength} onClick={() => void call(async () => (await api()).POST("/api/v1/vault/change-passphrase", { body: { old, new: fresh } }), t("changed")).then((ok) => { if (ok) { setOld(""); setFresh(""); } })}>{t("change")}</Button>
              <Button size="sm" variant="ghost" disabled={!old || running} onClick={() => void disable()}>{t("disable")}</Button>
            </div>
            <p className="text-xs text-muted">{t("disableHelp")}</p>
          </div>
        </div>
      )}
      <p className="text-xs text-muted">{t("limits")}</p>
      {running && <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{job.state.message || t("working")}</p><ProgressBar value={job.state.progress} label={t("working")} /></div>}
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}
