import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, Field, inputClass } from "@/components/fields";
import { Failed, Loading, Window, Working } from "@/components/page";
import { Select } from "@/components/Select";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { minutes } from "../settings/format";
import { above, Done, help, keepFocus, Problem, Rows, Section, Setting } from "../settings/parts";
import { reason } from "../settings/saving";
import { useVaultStatus, type VaultStatus } from "./hooks";

const IDLE = [5, 10, 30, 60, 0]; // minutes; 0 is never

/** Settings → Encrypted vault: what it protects and what not, turning it on and off, locking, the passphrase.
 *  `onSave` hears about the idle time, which is saved at once like the other settings. */
export function VaultSection({ onSave }: { onSave?: (saved: boolean) => void }) {
  const { t } = useTranslation("vault"), qc = useQueryClient(), status = useVaultStatus(), v = status.data;
  const [said, setSaid] = useState(""), top = useRef<HTMLDivElement>(null);
  const switched = async (text: string) => {
    setSaid(text);
    await qc.invalidateQueries({ queryKey: ["vault"] });
    top.current?.focus(); // the button that had the focus is gone
  };
  return (
    <Section title={t("title")} intro={t("help")}>
      {!v ? (status.isPending ? <Loading label={t("title")} rows={3} /> : <Failed onRetry={() => void status.refetch()} />) : (
        <div ref={top} tabIndex={-1} className="sd-bare outline-none">
          {said && <Done className="mb-4">{said}</Done>}
          {v.enabled ? <On v={v} onSave={onSave} onChanged={() => setSaid(t("changed"))} onOff={() => switched(t("disabled"))} /> : <Off v={v} onOn={() => switched(t("enabled"))} />}
        </div>
      )}
    </Section>
  );
}

/** What the vault does, what it does not do, and the one thing that cannot be put right afterwards. */
function Limits({ off = false }: { off?: boolean }) {
  const { t } = useTranslation("vault");
  const rows = [[t("protects"), t("protectsText")], [t("leavesOut"), t("limits")], [t("forgotten"), t("noRecovery")]] as const;
  return (
    <dl className="divide-y divide-border border-y border-border">
      {rows.map(([name, text], i) => (
        <div key={name} className="grid gap-x-6 gap-y-0.5 py-3 @min-[30rem]:grid-cols-[11rem_1fr]">
          <dt className="text-[0.875rem] font-medium leading-normal">{name}</dt>
          <dd className={cn("text-[0.875rem] leading-normal text-text-2", off && i === 2 && "font-medium text-danger")}>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Secret { key: string; label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; help?: string; error?: string; fresh?: boolean; autoFocus?: boolean }
/** Passphrases to type, and one box that shows them all. */
function Secrets({ of, disabled, className }: { of: Secret[]; disabled?: boolean; className?: string }) {
  const { t } = useTranslation("vault"), [show, setShow] = useState(false);
  return (
    <div className={cn("grid gap-4", className)}>
      {of.map((s) => (
        <Field key={s.key} label={s.label} help={s.help} error={s.error}>
          {(ids) => <input {...ids} type={show ? "text" : "password"} dir={s.value ? "auto" : undefined} autoComplete={s.fresh ? "new-password" : "current-password"} spellCheck={false} disabled={disabled} autoFocus={s.autoFocus} value={s.value} onChange={(e) => s.onChange(e.target.value)} onBlur={s.onBlur} className={inputClass} />}
        </Field>
      ))}
      <Check checked={show} onChange={setShow} className="-mt-2">{t("showPassphrase")}</Check>
    </div>
  );
}

/** A new passphrase, typed twice because nobody can recover it. What is wrong is said while typing. */
function useNewSecret(min: number) {
  const { t } = useTranslation("vault"), [first, setFirst] = useState(""), [again, setAgain] = useState(""), [left, setLeft] = useState(false);
  // told at the first letter that is wrong, and when the second field is left short
  const differs = again !== "" && again !== first && (left || !first.startsWith(again));
  return {
    value: first, ready: first.length >= min && first === again,
    fields: (one: string, two: string): Secret[] => [
      { key: "first", label: one, value: first, onChange: setFirst, fresh: true, help: first.length < min ? t("tooShort", { n: min }) : undefined },
      { key: "again", label: two, value: again, onChange: (x) => { setAgain(x); setLeft(false); }, onBlur: () => setLeft(true), fresh: true, error: differs ? t("mismatch") : undefined },
    ],
  };
}

function Off({ v, onOn }: { v: VaultStatus; onOn: () => Promise<void> }) {
  const { t } = useTranslation(["vault", "common"]), secret = useNewSecret(v.minLength), job = useJob();
  const running = job.state.status === "running";
  const turnOn = async () => {
    const end = await job.run(async () => unwrap(await (await api()).POST("/api/v1/vault/enable", { body: { passphrase: secret.value, idle_minutes: 10 } })).jobId);
    if (end.status === "done") await onOn();
  };
  return (
    <div className="@container">
      <Limits off />
      <form className="mt-6 max-w-[24rem]" onSubmit={(e) => { e.preventDefault(); if (secret.ready && !running) keepFocus(turnOn(), e.currentTarget.querySelector("input")); }}>
        <Secrets of={secret.fields(t("passphrase"), t("confirm"))} disabled={running} />
        {running ? <Working label={t("encrypting")} value={job.state.progress} className="mt-4" /> : <Button type="submit" className="mt-4" disabled={!secret.ready}>{t("enable")}</Button>}
        {job.state.status === "error" && <Problem className="mt-3">{reason(job.state.error, t)}</Problem>}
      </form>
      <p className={cn("mt-4", help)}>{t("idleNote")}</p>
    </div>
  );
}

function On({ v, onSave, onChanged, onOff }: { v: VaultStatus; onSave?: (saved: boolean) => void; onChanged: () => void; onOff: () => Promise<void> }) {
  const { t, i18n } = useTranslation(["vault", "common"]), qc = useQueryClient();
  const [asking, setAsking] = useState<"change" | "off" | null>(null), off = useJob();
  const [idle, setIdle] = useState<number | null>(null), [locking, setLocking] = useState(false);
  const [error, setError] = useState<{ at: "lock" | "idle" | "change"; text: string } | null>(null);
  const problem = (at: "lock" | "idle" | "change") => error?.at === at && <Problem className="mt-2">{error.text}</Problem>;

  const lock = async () => {
    setLocking(true); setError(null);
    try { unwrap(await (await api()).POST("/api/v1/vault/lock", { body: { force: true } })); await qc.invalidateQueries(); } // the lock screen takes over
    catch (e) { setError({ at: "lock", text: reason(e, t) }); }
    setLocking(false);
  };
  const keepIdle = async (n: number) => {
    setIdle(n); setError(null); onSave?.(false); // shown at once, and taken back when it cannot be saved
    try { unwrap(await (await api()).POST("/api/v1/vault/idle", { body: { minutes: n } })); await qc.invalidateQueries({ queryKey: ["vault"] }); onSave?.(true); }
    catch (e) { setError({ at: "idle", text: t("settings:notSaved", { error: reason(e, t) }) }); }
    setIdle(null);
  };
  const turnOff = async (passphrase: string) => {
    const end = await off.run(async () => unwrap(await (await api()).POST("/api/v1/vault/disable", { body: { passphrase } })).jobId);
    if (end.status === "done") { setAsking(null); await onOff(); }
  };
  const decrypting = off.state.status === "running" && <Working label={t("decrypting")} value={off.state.progress} />;
  const offError = off.state.status === "error" ? reason(off.state.error, t) : "";
  const times = IDLE.includes(v.idleMinutes) ? IDLE : [v.idleMinutes, ...IDLE];
  return (
    <div className="@container">
      <Rows className="mb-8">
        <Setting name={t("on")} sub={t("onHelp")} note={problem("lock")}><Button disabled={locking} onClick={() => keepFocus(lock())}>{t(locking ? "locking" : "lockNow")}</Button></Setting>
        <Setting id="vault-idle" name={t("idle")} sub={t("idleHelp")} note={problem("idle")}>
          <Select id="vault-idle" className="min-w-36" value={String(idle ?? v.idleMinutes)} onChange={(n) => void keepIdle(Number(n))} options={times.map((n) => ({ value: String(n), label: n === 0 ? t("never") : minutes(n, i18n.language) }))} />
        </Setting>
        <Setting name={t("passphrase")} sub={t("changeHelp")} note={problem("change")}><Button variant="secondary" onClick={() => { setError(null); setAsking("change"); }}>{t("changeAsk")}</Button></Setting>
        <Setting name={t("disable")} sub={t("disableHelp")} note={!asking && (decrypting ? <div className="mt-3">{decrypting}</div> : offError && <Problem className="mt-2">{offError}</Problem>)}>
          <Button variant="secondary" disabled={off.state.status === "running"} onClick={() => { off.reset(); setAsking("off"); }}>{t("disableAsk")}</Button>
        </Setting>
      </Rows>
      <Limits />
      {above(asking === "change" && <ChangeWindow min={v.minLength} onClose={() => setAsking(null)} onDone={() => { setAsking(null); onChanged(); }} onLost={(why) => setError({ at: "change", text: t("settings:notSaved", { error: why }) })} />)}
      {/* a failure that was already read in the window is not repeated under the row */}
      {above(asking === "off" && <OffWindow working={decrypting} error={offError} onTyping={off.reset} onClose={() => { if (offError) off.reset(); setAsking(null); }} onTurnOff={(p) => void turnOff(p)} />)}
    </div>
  );
}

/** A change that was sent cannot be called back: when the window is closed by then, `onLost` hears why it failed. */
function ChangeWindow({ min, onClose, onDone, onLost }: { min: number; onClose: () => void; onDone: () => void; onLost: (why: string) => void }) {
  const { t } = useTranslation(["vault", "common"]), secret = useNewSecret(min);
  const [old, setOld] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  const change = async () => {
    setBusy(true); setError("");
    try { unwrap(await (await api()).POST("/api/v1/vault/change-passphrase", { body: { old, new: secret.value } })); onDone(); return; }
    catch (e) { if (!open.current) onLost(reason(e, t)); else setError(reason(e, t)); }
    setBusy(false);
  };
  return (
    <Window title={t("change")} onClose={onClose} width="min(440px,100%)" foot={<>
      <Button variant="secondary" onClick={onClose}>{t(busy ? "common:actions.close" : "common:actions.cancel")}</Button>
      <Button type="submit" form="vault-change" disabled={busy || !old || !secret.ready}>{t(busy ? "settings:saving" : "change")}</Button>
    </>}>
      <form id="vault-change" onSubmit={(e) => { e.preventDefault(); if (old && secret.ready && !busy) keepFocus(change(), e.currentTarget.querySelector("input")); }}>
        <Secrets of={[{ key: "old", label: t("current"), value: old, onChange: (x) => { setOld(x); setError(""); }, error: error || undefined }, ...secret.fields(t("newPass"), t("confirmNew"))]} disabled={busy} />
      </form>
    </Window>
  );
}

function OffWindow({ working, error, onTyping, onClose, onTurnOff }: { working: ReactNode; error: string; onTyping: () => void; onClose: () => void; onTurnOff: (passphrase: string) => void }) {
  const { t } = useTranslation(["vault", "common"]), [pass, setPass] = useState("");
  return (
    <Window title={t("offTitle")} onClose={onClose} width="min(440px,100%)" foot={working ? undefined : <>
      <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
      <Button type="submit" form="vault-off" variant="danger" disabled={!pass}>{t("disable")}</Button>
    </>}>
      <p className="text-[0.875rem] leading-relaxed text-text-2">{t("offText")}</p>
      {working ? <div className="mt-5">{working}</div> : (
        <form id="vault-off" className="mt-4" onSubmit={(e) => { e.preventDefault(); if (pass) onTurnOff(pass); }}>
          <Secrets of={[{ key: "pass", label: t("passphrase"), value: pass, onChange: (x) => { setPass(x); onTyping(); }, error: error || undefined, autoFocus: true }]} />
        </form>
      )}
    </Window>
  );
}
