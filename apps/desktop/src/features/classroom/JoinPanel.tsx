import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, inputClass } from "@/components/fields";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { help, keepFocus, Problem } from "../settings/parts";
import { reason } from "../settings/saving";
import { parseAddress, showAddress, useClassroom, type FoundHost } from "./hooks";

/** The student's side: find the teacher's computer (or type its address), enter the code, use the teacher's model.
 *  It also stands in the first-launch screens. */
export function JoinPanel({ onJoined }: { onJoined?: () => void }) {
  const { t } = useTranslation(["classroom", "common"]);
  const qc = useQueryClient(), client = useClassroom().data?.client, find = useJob();
  // a class this computer was in fills in its address and the name; only the code is new
  const last = client?.saved && client.url ? parseAddress(client.url) : null;
  const [typed, setTyped] = useState<{ address?: string; name?: string }>({}), [code, setCode] = useState("");
  const address = typed.address ?? (last ? showAddress(last.host, last.port) : ""), name = typed.name ?? client?.name ?? "";
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const top = useRef<HTMLDivElement>(null), codeField = useRef<HTMLInputElement>(null);
  const looking = find.state.status === "running", found = (find.state.result as { hosts?: FoundHost[] } | null)?.hosts;
  const teacher = client?.hostName ?? client?.url ?? "", wrong = error && <Problem>{error}</Problem>;

  const act = async (run: () => Promise<{ data?: unknown; error?: unknown; response: Response }>, after?: () => void) => {
    setBusy(true); setError("");
    try {
      unwrap(await run());
      setCode("");
      await Promise.all([qc.invalidateQueries({ queryKey: ["classroom"] }), qc.invalidateQueries({ queryKey: ["models"] })]);
      top.current?.focus(); // the button that had the focus is gone
      after?.();
    } catch (e) { setError(reason(e, t)); }
    setBusy(false);
  };
  const connect = () => act(async () => (await api()).POST("/api/v1/classroom/join", { body: { ...parseAddress(address), code: code.trim(), name: name.trim() || t("defaultName") } }), onJoined);
  const pick = (h: FoundHost) => { setTyped({ ...typed, address: showAddress(h.host, h.port) }); codeField.current?.focus(); };

  return (
    // names come from other computers and may have no space to break at
    <div ref={top} tabIndex={-1} className="sd-bare @container outline-none [overflow-wrap:anywhere]">
      {client?.connected ? (
        <div className="border-y border-border py-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div role="status" className="min-w-0 flex-1 basis-64 [overflow-wrap:anywhere]">
              <p className="flex items-center gap-2 text-[0.90625rem] font-medium leading-snug"><span aria-hidden className="size-2 shrink-0 rounded-full bg-ok" /><span className="min-w-0">{t("connectedTo", { name: teacher })}</span></p>
              <p className={cn("mt-1", help)}>{t("connectedHelp")}</p>
              {client.model && <p className={cn("mt-1", help)}>{t("hostModel", { model: client.model })}</p>}
            </div>
            <Button variant="secondary" disabled={busy} onClick={() => keepFocus(act(async () => (await api()).POST("/api/v1/classroom/leave")))}>{t("leave")}</Button>
          </div>
          {wrong && <div className="mt-2">{wrong}</div>}
          <p className={cn("mt-3 max-w-[62ch]", help)}>{t("privacy")}</p>
        </div>
      ) : (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); keepFocus(connect()); }}>
          <p className={help}>{last ? t("savedHost", { name: teacher }) : t("joinHelp")}</p>
          <div className="grid gap-2">
            <Button variant="secondary" className="justify-self-start" disabled={looking} onClick={() => keepFocus(find.run(async () => unwrap(await (await api()).POST("/api/v1/classroom/discover")).jobId))}>{t(looking ? "searching" : "find")}</Button>
            {find.state.status === "error" && <Problem>{reason(find.state.error, t)}</Problem>}
            {found?.length === 0 && <p role="status" className={help}>{t("noneFound")}</p>}
            {!!found?.length && (
              <ul aria-label={t("found")} className="divide-y divide-border border-y border-border">
                {found.map((h) => (
                  <li key={`${h.host}:${h.port}`}>
                    <button type="button" aria-pressed={address === showAddress(h.host, h.port)} onClick={() => pick(h)} className="block w-full px-2 py-2 text-start transition-colors [overflow-wrap:anywhere] hover:bg-fill aria-pressed:bg-accent-wash aria-pressed:text-accent-wash-ink">
                      {/* one under the other: this column is narrow and names can be long */}
                      <span dir="auto" className="block w-fit max-w-full text-[0.875rem] font-medium">{h.name}</span>
                      <span className="flex flex-wrap gap-x-4 text-[0.8125rem] text-muted"><span dir="ltr">{showAddress(h.host, h.port)}</span>{h.model && <span dir="auto">{h.model}</span>}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 @min-[34rem]:grid-cols-[1.4fr_1fr_1fr]">
            <Field label={t("address")} className="col-span-2 @min-[34rem]:col-span-1">{(ids) => <input {...ids} dir="ltr" autoComplete="off" spellCheck={false} maxLength={200} value={address} onChange={(e) => setTyped({ ...typed, address: e.target.value })} placeholder="192.168.1.20" className={inputClass} />}</Field>
            <Field label={t("code")}>{(ids) => <input {...ids} ref={codeField} dir="ltr" autoComplete="off" spellCheck={false} maxLength={12} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className={cn(inputClass, "font-medium tracking-[0.12em]")} />}</Field>
            <Field label={t("yourName")}>{(ids) => <input {...ids} dir={name ? "auto" : undefined} autoComplete="off" maxLength={40} value={name} onChange={(e) => setTyped({ ...typed, name: e.target.value })} placeholder={t("defaultName")} className={inputClass} />}</Field>
          </div>
          {/* what is sent is said before the button that starts sending it */}
          <p className={help}>{t("privacy")}</p>
          <Button type="submit" variant="secondary" className="justify-self-start" disabled={busy || !address.trim() || code.trim().length < 3}>{t(busy ? "connecting" : "connect")}</Button>
          {wrong}
        </form>
      )}
    </div>
  );
}
