import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Eye, EyeOff, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BrandMark } from "@/components/BrandMark";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useSeconds } from "@/lib/seconds";
import { applyUiToDocument, useUi } from "@/stores/ui";

/** Shown instead of the app while the vault is locked. Nothing behind it can be reached (the backend answers 423).
 *  It stands on the binding in both themes, so its few colours are its own. */
export function LockScreen() {
  const { t } = useTranslation(["vault", "common"]);
  const qc = useQueryClient();
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // the app's frame takes the theme mark with it when it goes, so this screen puts the person's choice back
  const theme = useUi((s) => s.theme), textScale = useUi((s) => s.textScale), dyslexiaFont = useUi((s) => s.dyslexiaFont);
  useEffect(() => applyUiToDocument({ theme, textScale, dyslexiaFont }), [theme, textScale, dyslexiaFont]);
  const unlock = async () => {
    setBusy(true); setError(null);
    try {
      const res = await (await api()).POST("/api/v1/vault/unlock", { body: { passphrase: pass } });
      if (res.error === undefined) {
        await qc.invalidateQueries(); // the app takes the screen; until then this stays "Unlocking"
        setBusy(false);
        return;
      }
      const why = (res.error as { detail?: unknown }).detail;
      setError(typeof why === "string" ? why : t("failed")); // a refused request can answer with a list
    } catch { setError(t("common:status.downHelp")); }
    setBusy(false);
    field.current?.focus(); // what was typed stays, to be looked at and put right
  };
  return (
    <main className="fixed inset-0 z-[60] overflow-y-auto bg-binding text-binding-text" aria-labelledby="lock-title">
      <div className="flex min-h-full flex-col items-center justify-center px-6 py-10">
        <form className="w-full max-w-[360px]" onSubmit={(e) => { e.preventDefault(); if (pass && !busy) void unlock(); }}>
          <BrandMark className="mx-auto size-12 text-[#f2f5f3]" />
          <h1 id="lock-title" className="title-serif mt-5 text-center text-[1.875rem] leading-[2.375rem] text-[#f2f5f3]">{t("lockedTitle")}</h1>
          <p id="lock-help" className="mt-2 text-center text-[0.875rem] leading-[1.3125rem] text-binding-muted [text-wrap:balance]">{t("lockedHelp")}</p>

          <label htmlFor="lock-pass" className="mb-1.5 mt-8 block text-[0.8125rem] font-medium">{t("passphrase")}</label>
          <span className="relative block">
            <input
              ref={field} id="lock-pass" type={show ? "text" : "password"} autoFocus autoComplete="current-password" spellCheck={false}
              value={pass} readOnly={busy} aria-invalid={error ? true : undefined} aria-describedby={error ? "lock-wrong" : "lock-help"}
              onChange={(e) => { setPass(e.target.value); setError(null); }}
              className="h-11 w-full rounded-control border border-binding-muted/60 bg-binding-raised pe-11 ps-3.5 text-[1rem] text-[#f2f5f3] aria-[invalid=true]:border-[#f4b9b2]"
            />
            <button
              type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={t("showPassphrase")} title={t("showPassphrase")}
              className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-control text-binding-muted hover:text-binding-text"
            >
              {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </span>
          {/* room for one line of trouble, so the button does not move under the pointer */}
          <div className="min-h-10 py-2">
            {error && (
              <p id="lock-wrong" role="alert" className="flex items-start gap-2 text-[0.8125rem] leading-5 text-[#f4b9b2] [overflow-wrap:anywhere]">
                <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />{error}
              </p>
            )}
          </div>
          <button
            type="submit" disabled={busy || !pass}
            className={cn("flex h-11 w-full items-center justify-center gap-2 rounded-control bg-brass text-[0.9375rem] font-medium text-[#17130a] transition-colors enabled:hover:bg-[#dbb76c]", busy ? "cursor-progress" : "disabled:cursor-not-allowed disabled:bg-binding-active disabled:text-binding-muted")}
          >
            {busy ? <Opening label={t("unlocking")} /> : t("unlock")}
          </button>
          <p className="mt-8 text-center text-[0.78125rem] leading-[1.125rem] text-binding-muted [text-wrap:balance]">{t("lockedNoRecovery")}</p>
        </form>
      </div>
    </main>
  );
}

/** Opening takes as long as the computer takes: a turning mark and, after a moment, the seconds. */
function Opening({ label }: { label: string }) {
  const { t } = useTranslation();
  const [since] = useState(() => Date.now());
  const seconds = useSeconds(since);
  return (
    <>
      <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
      <span role="status">{label}</span>
      {seconds >= 2 && <span aria-hidden className="text-[0.8125rem] tabular-nums">{t("status.seconds", { count: seconds })}</span>}
    </>
  );
}
