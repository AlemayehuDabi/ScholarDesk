import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Lock } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BrandMark } from "@/components/BrandMark";
import { api } from "@/lib/api";

/** Shown instead of the app while the vault is locked. Nothing behind it can be reached (the backend answers 423). */
export function LockScreen() {
  const { t } = useTranslation("vault");
  const qc = useQueryClient();
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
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
    <main
      className="fixed inset-0 z-[60] flex items-center justify-center bg-binding bg-[radial-gradient(ellipse_at_50%_35%,var(--binding-raised),transparent_65%)] p-6 text-binding-text"
      aria-labelledby="lock-title"
    >
      <form className="w-full max-w-sm space-y-5 text-center" onSubmit={(e) => { e.preventDefault(); if (pass) void unlock(); }}>
        <div className="mx-auto grid size-[72px] place-items-center rounded-full border border-binding-rule bg-binding-raised text-[#f2f5f3]">
          <BrandMark className="h-8 w-7" />
        </div>
        <div className="space-y-2">
          <h1 id="lock-title" className="title-serif flex items-center justify-center gap-2.5 text-[1.9rem] text-[#f2f5f3]">
            <Lock className="size-5 text-brass" aria-hidden />{t("lockedTitle")}
          </h1>
          <p className="text-sm text-binding-muted">{t("lockedHelp")}</p>
        </div>
        <div className="text-start text-sm">
          <label htmlFor="lock-pass" className="mb-1.5 block font-medium text-binding-text">{t("passphrase")}</label>
          <span className="relative block">
            <input
              id="lock-pass" type={show ? "text" : "password"} autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)}
              className="h-11 w-full rounded-lg border border-binding-rule bg-binding-raised pe-11 ps-3.5 text-base text-[#f2f5f3] placeholder:text-binding-muted"
            />
            <button
              type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={t("showPassphrase")}
              className="absolute inset-y-0 end-0 grid w-11 place-items-center text-binding-muted hover:text-binding-text"
            >
              {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </span>
        </div>
        {error && <p role="alert" className="rounded-lg bg-danger-wash px-3 py-2 text-start text-sm text-danger">{error}</p>}
        <button
          type="submit" disabled={busy || !pass}
          className="h-11 w-full rounded-lg bg-brass text-[15px] font-medium text-[#17130a] transition-colors hover:bg-[#dbb76c] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? t("unlocking") : t("unlock")}
        </button>
      </form>
    </main>
  );
}
