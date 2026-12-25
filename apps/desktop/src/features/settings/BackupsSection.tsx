import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/components/fields";
import { ToolMenu } from "@/components/Menu";
import { Failed, List, Loading, Row, useConfirm, Working } from "@/components/page";
import { Select } from "@/components/Select";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { getBackendInfo, isTauri } from "@/lib/backend";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { pickFile, pickSavePath } from "@/lib/platform";
import { when } from "@/lib/when";
import { joined, size } from "./format";
import { above, Done, help, keepFocus, Problem, Rows, Section, Setting } from "./parts";
import { reason } from "./saving";

interface BackupInfo { name: string; bytes: number; project: string; createdAt: string; counts?: Record<string, number> }
/** The parts of a backup that people know by name, and their words. */
const PARTS = [["library_docs", "papers"], ["documents", "documents"], ["chats", "chats"], ["cards", "cards"], ["quizzes", "quizzes"]] as const;
const isEmpty = (counts?: Record<string, number>) => !!counts && Object.keys(counts).length > 0 && Object.values(counts).every((n) => n === 0);
const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** One file for each project, to keep on a USB stick or to restore on another computer. */
export function BackupsSection() {
  const { t, i18n } = useTranslation(["backups", "settings", "common"]), lang = i18n.language;
  const qc = useQueryClient(), job = useJob(), [ask, asking] = useConfirm();
  const projects = useQuery({ queryKey: ["projects"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/projects")) as unknown as { id: string; name: string }[] });
  const backups = useQuery({ queryKey: ["backups"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/backups")) as unknown as BackupInfo[] });
  const [picked, setPicked] = useState(""), [path, setPath] = useState("");
  const [doing, setDoing] = useState<{ label: string; stop: boolean } | null>(null), [copying, setCopying] = useState("");
  const [said, setSaid] = useState<{ how: "done" | "stopped" | "failed"; text: string } | null>(null);
  // what happens is told above the list, also when a row far down started it
  const news = useRef<HTMLDivElement>(null), listName = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (doing || said) news.current?.scrollIntoView({ block: "nearest" }); }, [doing, said]);
  const project = projects.data?.find((p) => p.id === picked) ?? projects.data?.[0], running = doing !== null;

  const run = async (label: string, stop: boolean, start: () => Promise<string>, done: (r: Record<string, unknown>) => typeof said, failed: string) => {
    setSaid(null); setDoing({ label, stop });
    const end = await job.run(start);
    setSaid(end.status === "done" ? done(end.result as Record<string, unknown>) : end.status === "cancelled" ? { how: "stopped", text: t("stopped") } : { how: "failed", text: t(failed, { error: reason(end.error, t) }) });
    setDoing(null);
    await qc.invalidateQueries(stop ? { queryKey: ["backups"] } : undefined); // a restored project adds to every other page
  };
  const make = (p: { id: string; name: string }) => run(
    t("making", { name: p.name }), true, // stopping leaves nothing behind
    async () => unwrap(await (await api()).POST("/api/v1/projects/{project_id}/backup", { params: { path: { project_id: p.id } } })).jobId,
    (r) => (isEmpty(r.counts as Record<string, number>) ? { how: "failed", text: t("madeEmpty", { name: p.name }) } : { how: "done", text: t("made", { name: p.name }) }), "makeFailed",
  );
  const restore = async (what: string, body: { name?: string; path?: string }) => {
    if (!(await ask({ title: t("restoreTitle", { name: what }), body: t("restoreBody"), action: t("restore") }))) return;
    await run(
      t("restoring", { name: what }), false, // half a restore would leave papers that cannot be searched
      async () => unwrap(await (await api()).POST("/api/v1/projects/restore", { body })).jobId, (r) => ({ how: "done", text: t("restored", { name: String(r.name) }) }), "restoreFailed",
    );
  };
  const saveCopy = async (b: BackupInfo) => {
    setSaid(null);
    try {
      if (isTauri()) {
        const dest = await pickSavePath(b.name, "zip");
        if (!dest) return;
        setCopying(b.name);
        unwrap(await (await api()).POST("/api/v1/backups/{name}/copy", { params: { path: { name: b.name } }, body: { dest } }));
        setSaid({ how: "done", text: t("savedTo", { where: dest }) });
      } else {
        setCopying(b.name);
        const { baseUrl, token } = await getBackendInfo();
        const res = await fetch(`${baseUrl}/api/v1/backups/${encodeURIComponent(b.name)}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { detail?: string } | null)?.detail);
        const url = URL.createObjectURL(await res.blob()), a = document.createElement("a");
        a.href = url; a.download = b.name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setSaid({ how: "done", text: t("savedTo", { where: b.name }) });
      }
    } catch (e) { setSaid({ how: "failed", text: t("copyFailed", { error: reason(e, t) }) }); } finally { setCopying(""); }
  };
  const remove = async (b: BackupInfo) => {
    if (!(await ask({ title: t("deleteTitle"), body: t("deleteBody", { project: b.project, when: when(b.createdAt, lang) }), action: t("common:actions.delete"), danger: true }))) return;
    setSaid(null);
    try {
      unwrap(await (await api()).DELETE("/api/v1/backups/{name}", { params: { path: { name: b.name } } }));
      await qc.invalidateQueries({ queryKey: ["backups"] });
      listName.current?.focus(); // the row that had the focus is gone
    } catch (e) { setSaid({ how: "failed", text: t("deleteFailed", { error: reason(e, t) }) }); }
  };
  const chooseFile = async () => { const f = await pickFile(["zip"]); if (f) await restore(fileName(f), { path: f }); };

  return (
    <Section title={t("title")} intro={t("help")}>
      <Rows>
        <Setting name={t("makeTitle")} sub={projects.data?.length === 0 ? t("noProjects") : t("makeHelp")} note={!projects.data && projects.isError && <div className="mt-3"><Failed onRetry={() => void projects.refetch()} /></div>}>
          {project && <>
            {/* the shared Select cannot cut one very long word without the min-w-0 */}
            {projects.data!.length > 1 ? <Select aria-label={t("project")} className="max-w-56 [&>span]:min-w-0" value={project.id} onChange={setPicked} disabled={running} options={projects.data!.map((p) => ({ value: p.id, label: p.name }))} />
              : <span dir="auto" className="max-w-56 truncate px-1 text-[0.875rem]" title={project.name}>{project.name}</span>}
            <Button disabled={running} onClick={() => keepFocus(make(project))}>{t("make")}</Button>
          </>}
        </Setting>
        <Setting name={t("fromFile")} sub={t("fromFileHelp")}>
          {isTauri() ? <Button variant="secondary" disabled={running} onClick={() => keepFocus(chooseFile())}>{t("chooseFile")}</Button> : (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (path.trim() && !running) keepFocus(restore(fileName(path.trim()), { path: path.trim() })); }}>
              <input aria-label={t("pathLabel")} value={path} onChange={(e) => setPath(e.target.value)} dir="ltr" spellCheck={false} placeholder="/media/usb/project.scholardesk.zip" className={cn(inputClass, "w-64")} />
              <Button type="submit" variant="secondary" disabled={!path.trim() || running}>{t("restoreAsk")}</Button>
            </form>
          )}
        </Setting>
      </Rows>
      <div ref={news} className="scroll-my-4">
        {doing && <Working label={doing.label} value={job.state.progress} onStop={doing.stop ? () => void job.cancel() : undefined} className="pt-5" />}
        {said?.how === "done" ? <Done className="pt-4">{said.text}</Done> : said?.how === "stopped" ? <p role="status" className="pt-4 text-[0.875rem] leading-normal">{said.text}</p> : said && <Problem className="pt-4 text-[0.875rem]">{said.text}</Problem>}
      </div>

      <h3 ref={listName} tabIndex={-1} className="title-serif sd-bare mt-9 text-[1.0625rem] outline-none">{t("list")}</h3>
      <p className={cn("mb-3 mt-1", help)}>{t(backups.data?.length === 0 ? "none" : "listHelp")}</p>
      {!backups.data ? (backups.isError ? <Failed onRetry={() => void backups.refetch()} /> : <Loading label={t("list")} rows={2} />) : backups.data.length > 0 && (
        <List label={t("list")}>
          {backups.data.map((b) => {
            const parts = PARTS.filter(([k]) => b.counts?.[k]).map(([k, word]) => t(word, { count: b.counts![k] })), one = { project: b.project, when: when(b.createdAt, lang) };
            return (
              <Row key={b.name} title={b.project} sub={<>
                <span className="flex gap-3"><span className="first-letter:uppercase" title={new Date(b.createdAt).toLocaleString(lang)}>{one.when}</span><span>{size(b.bytes, lang)}</span></span>
                {isEmpty(b.counts) ? <span className="block whitespace-normal text-danger">{t("empty")}</span> : parts.length > 0 && <span className="block whitespace-normal">{joined(parts, lang)}</span>}
              </>}>
                <Button size="sm" variant="ghost" disabled={copying !== ""} aria-label={t("saveCopyOne", one)} onClick={(e) => keepFocus(saveCopy(b), e.currentTarget)}>{t(copying === b.name ? "settings:saving" : "saveCopy")}</Button>
                <Button size="sm" variant="ghost" disabled={running} aria-label={t("restoreOne", one)} onClick={(e) => keepFocus(restore(b.project, { name: b.name }), e.currentTarget)}>{t("restoreAsk")}</Button>
                <ToolMenu icon={MoreHorizontal} label={t("moreOne", one)} align="end" items={[{ key: "delete", label: t("common:actions.delete"), icon: Trash2, danger: true, onSelect: () => void remove(b) }]} />
              </Row>
            );
          })}
        </List>
      )}
      {above(asking)}
    </Section>
  );
}
