import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";

/** Shown instead of the app while the vault is locked. Nothing behind it can be reached (the backend answers 423). */
export function LockScreen() {
  const { t } = useTranslation("vault");
  const qc = useQueryClient();
  const [pass, setPass] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const unlock = async () => {
    setBusy(true); setError(null);
    const res = await (await api()).POST("/api/v1/vault/unlock", { body: { passphrase: pass } });
    setBusy(false);
    if (res.error !== undefined) { setError(String((res.error as { detail?: unknown }).detail ?? t("failed"))); return; }
    setPass("");
    await qc.invalidateQueries();
  };
  return (
    <main className="fixed inset-0 z-[60] flex items-center justify-center bg-bg p-6" aria-labelledby="lock-title">
      <form className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-surface p-8 text-center" onSubmit={(e) => { e.preventDefault(); if (pass) void unlock(); }}>
        <Lock className="mx-auto size-8 text-muted" aria-hidden />
        <h1 id="lock-title" className="text-xl font-semibold">{t("lockedTitle")}</h1>
        <p className="text-sm text-muted">{t("lockedHelp")}</p>
        <label className="block text-start text-sm"><span className="mb-1 block font-medium">{t("passphrase")}</span>
          <input type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} className="w-full rounded-md border border-border bg-bg px-3 py-2" /></label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !pass}>{busy ? t("unlocking") : t("unlock")}</Button>
      </form>
    </main>
  );
}
