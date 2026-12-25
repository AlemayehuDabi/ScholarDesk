import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Field, inputClass } from "@/components/fields";
import { List, Row, useConfirm } from "@/components/page";
import { Select } from "@/components/Select";
import { Tip } from "@/components/tools";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago } from "../settings/format";
import { above, help, keepFocus, Problem } from "../settings/parts";
import { reason } from "../settings/saving";
import { parseAddress, PORT, showAddress, useClassroom, type HostStatus } from "./hooks";

/** "start", "stop", "code", or the id of the student who is being removed. */
type What = string;
interface Wrong { at: What; text: string }

/** The teacher's side: share this computer's model with the class, see who is connected and how busy it is. */
export function HostPanel() {
  const { t, i18n } = useTranslation(["classroom", "common"]);
  const qc = useQueryClient(), host = useClassroom().data?.host, model = useModel();
  const [name, setName] = useState(""), [atOnce, setAtOnce] = useState(2);
  const [doing, setDoing] = useState<What | null>(null), [wrong, setWrong] = useState<Wrong | null>(null);
  const [ask, asking] = useConfirm(), top = useRef<HTMLDivElement>(null);

  const act = async (what: What, run: () => Promise<{ data?: unknown; error?: unknown; response: Response }>) => {
    setDoing(what); setWrong(null);
    let done = true;
    try { unwrap(await run()); } catch (e) { done = false; setWrong({ at: what, text: reason(e, t) }); }
    await qc.invalidateQueries({ queryKey: ["classroom"] });
    setDoing(null);
    if (done && (what === "start" || what === "stop")) top.current?.focus(); // the button that had the focus is gone
    return done;
  };
  const start = () => act("start", async () => (await api()).POST("/api/v1/classroom/host/start", { body: { name: name.trim() || null, port: PORT, concurrency: atOnce } }));
  const stop = async (h: HostStatus) => {
    if (h.students.length && !(await ask({ title: t("stopTitle"), body: t("stopBody"), action: t("hostStop"), danger: true }))) return;
    await act("stop", async () => (await api()).POST("/api/v1/classroom/host/stop"));
  };

  if (!host) return null;
  return (
    <div ref={top} tabIndex={-1} className="sd-bare outline-none">
      {host.running ? (
        <Running
          host={host} doing={doing} wrong={wrong} lang={i18n.language} onStop={(from) => keepFocus(stop(host), from)}
          onNewCode={(from) => keepFocus(act("code", async () => (await api()).POST("/api/v1/classroom/host/rotate-code")), from)}
          onRemove={(id) => act(id, async () => (await api()).DELETE("/api/v1/classroom/host/students/{student_id}", { params: { path: { student_id: id } } }))}
          notice={<ModelNotice model={model} text={t("modelGone")} className="mt-4"><ChooseModel model={model} /></ModelNotice>}
        />
      ) : (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); keepFocus(start()); }}>
          <p className={help}>{t("hostHelp")}</p>
          <ModelNotice model={model} text={t("modelFirst")}><ChooseModel model={model} /></ModelNotice>
          <Field label={t("className")}>{(ids) => <input {...ids} dir={name ? "auto" : undefined} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("classNamePlaceholder")} className={inputClass} />}</Field>
          <Field label={t("concurrency")} help={t("concurrencyHelp")}>
            {({ id }) => <Select id={id} value={String(atOnce)} onChange={(n) => setAtOnce(Number(n))} options={[1, 2, 3, 4, 6, 8].map((n) => ({ value: String(n), label: t("atOnce", { count: n }) }))} />}
          </Field>
          <Button type="submit" variant="secondary" className="justify-self-start" disabled={model.none || doing !== null}>{t(doing === "start" ? "starting" : "hostStart")}</Button>
          {wrong && <Problem>{wrong.text}</Problem>}
          <p className={help}>{t("hostPrivacy")}</p>
        </form>
      )}
      {above(asking)}
    </div>
  );
}

interface RunningProps { host: HostStatus; doing: What | null; wrong: Wrong | null; lang: string; notice: React.ReactNode; onStop: (from: HTMLElement) => void; onNewCode: (from: HTMLElement) => void; onRemove: (id: string) => Promise<boolean> }
function Running({ host, doing, wrong, lang, notice, onStop, onNewCode, onRemove }: RunningProps) {
  const { t } = useTranslation("classroom"), studentsName = useRef<HTMLHeadingElement>(null);
  // a removed student's row is gone: the focus goes to the name of the list
  const remove = (id: string, from: HTMLElement) => keepFocus(onRemove(id).then((done) => { if (done) studentsName.current?.focus(); }), from);
  const ofRow = host.students.some((s) => s.id === wrong?.at); // told in the row itself: a long list hides the top
  const facts = [["running", host.active], ["waiting", host.waiting], ["served", host.served]] as const;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="title-serif me-auto min-w-0 text-[1.0625rem] leading-snug [overflow-wrap:anywhere]">{t("openName", { name: host.name })}</h3>
        <Tip label={t("newCodeHelp")}><Button variant="secondary" disabled={doing !== null} onClick={(e) => onNewCode(e.currentTarget)}>{t("newCode")}</Button></Tip>
        <Button variant="secondary" disabled={doing !== null} onClick={(e) => onStop(e.currentTarget)}>{t(doing === "stop" ? "stopping" : "hostStop")}</Button>
      </div>
      {wrong && !ofRow && <Problem className="mb-3">{wrong.text}</Problem>}
      {/* The board: read from the back of the room, so the code is as large as the page allows. */}
      <div role="status" className="@container rounded-[10px] bg-binding px-7 pb-6 pt-5 text-binding-text ring-1 ring-binding-rule">
        <p className="text-[0.875rem] text-binding-muted">{t("shareCode")}</p>
        <p dir="ltr" className="whitespace-nowrap pb-[0.18em] pt-2 text-start font-sans text-[clamp(3rem,19.5cqw,9rem)] font-semibold leading-none tracking-[0.03em] text-white rtl:text-end">
          <span aria-hidden>{host.code.slice(0, 3)}<span className="ms-[0.3em]">{host.code.slice(3)}</span></span>
          <span className="sr-only">{t("codeLabel", { code: host.code.split("").join(" ") })}</span>
        </p>
        <p className="text-[0.875rem] leading-normal text-binding-muted">
          {host.addresses.length ? <>{t("typeAddress")} {host.addresses.map(parseAddress).map((a) => <span key={a.host} dir="ltr" className="me-3 inline-block font-medium text-white">{showAddress(a.host, a.port)}</span>)}</> : t("noAddress")}
        </p>
      </div>
      {notice}
      <div className="mt-4 flex flex-wrap items-baseline gap-x-7 gap-y-1 text-[0.875rem]">
        <dl role="group" aria-label={t("queue")} className="flex flex-wrap gap-x-7 gap-y-1">
          {facts.map(([key, n]) => <div key={key} className="flex items-baseline gap-2"><dt className="text-muted">{t(key)}</dt><dd className="font-medium tabular-nums">{n}</dd></div>)}
        </dl>
        {host.model && <p className="ms-auto min-w-0 text-muted [overflow-wrap:anywhere]">{t("hostModel", { model: host.model })}</p>}
      </div>
      <h3 ref={studentsName} tabIndex={-1} className="title-serif sd-bare mb-2.5 mt-8 text-[1.0625rem] outline-none">{t("students")}{host.students.length > 0 && <span className="ms-2 font-sans text-[0.875rem] font-normal tabular-nums text-muted">{host.students.length}</span>}</h3>
      {host.students.length === 0 ? <p className={cn("border-t border-border pt-3", help)}>{t("noStudents")}</p> : (
        <List label={t("students")}>
          {host.students.map((s) => (
            <Row key={s.id} title={s.name} sub={s.inflight > 0 ? t("working") : t("idle", { when: ago(s.idleSeconds, lang) })} end={t("requests", { count: s.requests })} note={wrong?.at === s.id && <Problem>{wrong.text}</Problem>}>
              <Button size="sm" variant="ghost" disabled={doing !== null} aria-label={t("remove", { name: s.name })} onClick={(e) => remove(s.id, e.currentTarget)}>{t("removeShort")}</Button>
            </Row>
          ))}
        </List>
      )}
      <p className={cn("mt-4 max-w-[62ch]", help)}>{t("hostPrivacy")}</p>
    </>
  );
}
