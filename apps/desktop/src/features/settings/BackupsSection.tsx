import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, ProgressBar } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { getBackendInfo, isTauri } from "@/lib/backend";
import { useJob } from "@/lib/jobs";
import { pickFile, pickSavePath } from "@/lib/platform";

interface BackupInfo { name: string; bytes: number; project: string; createdAt: string }

/** One zip per project that can be copied to a USB stick and restored on another computer. */
export function BackupsSection() {
  const { t, i18n } = useTranslation("backups");
  const qc = useQueryClient();
  const projects = useQuery({ queryKey: ["projects"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/projects")) as unknown as { id: string; name: string }[] });
  const backups = useQuery({ queryKey: ["backups"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/backups")) as unknown as BackupInfo[] });
  const [project, setProject] = useState("");
  const [path, setPath] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const job = useJob();
  const chosen = project || projects.data?.[0]?.id || "";

  const run = async (start: () => Promise<string>, done: (r: Record<string, unknown>) => string) => {
    setMsg(null);
    const s = await job.run(start);
    if (s.status === "done") setMsg(done(s.result as Record<string, unknown>));
    await Promise.all([qc.invalidateQueries({ queryKey: ["backups"] }), qc.invalidateQueries({ queryKey: ["projects"] })]);
  };
  const make = () => run(async () => unwrap(await (await api()).POST("/api/v1/projects/{project_id}/backup", { params: { path: { project_id: chosen } } })).jobId, (r) => t("made", { name: String(r.name) }));
  const restore = (body: { name?: string; path?: string }) => run(async () => unwrap(await (await api()).POST("/api/v1/projects/restore", { body })).jobId, (r) => t("restored", { name: String(r.name) }));
  const saveCopy = async (b: BackupInfo) => {
    try {
      if (isTauri()) {
        const dest = await pickSavePath(b.name, "zip");
        if (!dest) return;
        unwrap(await (await api()).POST("/api/v1/backups/{name}/copy", { params: { path: { name: b.name } }, body: { dest } }));
        setMsg(t("savedTo", { where: dest }));
        return;
      }
      const { baseUrl, token } = await getBackendInfo();
      const res = await fetch(`${baseUrl}/api/v1/backups/${encodeURIComponent(b.name)}`, { headers: { Authorization: `Bearer ${token}` } });
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = b.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMsg(t("savedTo", { where: b.name }));
    } catch (e) { setMsg(t("error", { error: e instanceof Error ? e.message : String(e) })); }
  };
  const remove = async (b: BackupInfo) => {
    if (!window.confirm(t("confirmDelete", { name: b.name }))) return;
    await (await api()).DELETE("/api/v1/backups/{name}", { params: { path: { name: b.name } } });
    await qc.invalidateQueries({ queryKey: ["backups"] });
  };
  const chooseFile = async () => { const f = await pickFile(["zip"]); if (f) await restore({ path: f }); };
  const when = (iso: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const running = job.state.status === "running";

  return (
    <section aria-label={t("title")} className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted">{t("help")}</p>
      {projects.data?.length === 0 ? <p className="text-sm text-muted">{t("noProjects")}</p> : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">{t("project")}</span>
            <select value={chosen} onChange={(e) => setProject(e.target.value)} className="rounded border border-border bg-bg px-2 py-1.5">{projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <Button size="sm" disabled={!chosen || running} onClick={() => void make()}>{t("make")}</Button>
        </div>
      )}
      {running && <div role="status" aria-live="polite" className="space-y-1 text-sm"><p>{job.state.message || t("working")}</p><ProgressBar value={job.state.progress} label={t("working")} /></div>}
      {job.state.status === "error" && <p role="alert" className="text-sm text-danger">{t("error", { error: job.state.error ?? "" })}</p>}
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {(backups.data?.length ?? 0) > 0 && (
        <ul aria-label={t("list")} className="space-y-2">
          {backups.data!.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center gap-2 rounded border border-border p-2 text-sm">
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{b.project}</div><div className="text-xs text-muted">{when(b.createdAt)} · {Math.max(1, Math.round(b.bytes / 1e6))} MB</div></div>
              <Button size="sm" variant="secondary" disabled={running} onClick={() => void restore({ name: b.name })} aria-label={t("restoreOne", { project: b.project })}>{t("restore")}</Button>
              <Button size="sm" variant="ghost" onClick={() => void saveCopy(b)} aria-label={t("saveCopyOne", { project: b.project })}>{t("saveCopy")}</Button>
              <Button size="sm" variant="ghost" onClick={() => void remove(b)} aria-label={t("deleteOne", { project: b.project })}>{t("delete")}</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-1 border-t border-border pt-3">
        <h3 className="text-sm font-medium">{t("fromFile")}</h3>
        {isTauri() ? <Button size="sm" variant="secondary" disabled={running} onClick={() => void chooseFile()}>{t("chooseFile")}</Button> : (
          <div className="flex gap-2"><input aria-label={t("pathLabel")} value={path} onChange={(e) => setPath(e.target.value)} dir="ltr" placeholder="/media/usb/project.scholardesk.zip" className="flex-1 rounded border border-border bg-bg px-2 py-1.5 text-sm" />
            <Button size="sm" variant="secondary" disabled={!path.trim() || running} onClick={() => void restore({ path: path.trim() })}>{t("restore")}</Button></div>
        )}
      </div>
    </section>
  );
}
