import { FolderOpen, MoreHorizontal, Trash2 } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Failed, List, Loading, Page, PageBar, useConfirm, Working } from "@/components/page";
import { ToolButton } from "@/components/tools";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { isolate } from "@/lib/bidi";
import { arrange, canRun, type Model } from "./arrange";
import { useCatalog, useEngine, useHardware, useInstalled, useRefreshModels } from "./hooks";
import { ImportModel } from "./ImportModel";
import { getModel, removeModel, startModel, stopModelJob, useModelJobs } from "./jobs";
import { About, Group, Item, useHeld } from "./rows";
import { diskSize, errorText, jobStep, num } from "./say";

/** The model that writes: first the one that answers now (or the best next step when none does), then the others on
 *  this computer, then the ones that can be downloaded, those that fit it first. */
export function ModelsPage() {
  const { t, i18n } = useTranslation(["models", "common"]);
  const hw = useHardware(), catalog = useCatalog(), installed = useInstalled(), engine = useEngine(), refresh = useRefreshModels();
  const { job, trouble } = useModelJobs();
  const [importing, setImporting] = useState(false), [ask, asking] = useConfirm();
  const nowBox = useHeld<HTMLElement>();
  const heading = useRef<HTMLHeadingElement>(null), uid = useId(), lang = i18n.language;

  const page = (body: ReactNode) => (
    <Page bar={<PageBar title={t("title")}><ToolButton icon={FolderOpen} label={t("importTitle")} showLabel onClick={() => setImporting(true)} /></PageBar>}>
      {body}
      {importing && <ImportModel refresh={refresh} onClose={() => setImporting(false)} />}
      {asking}
    </Page>
  );
  const unreachable = [catalog, installed, engine].some((q) => q.isError) && <Failed onRetry={() => void refresh()}>{t("trouble.backend")}</Failed>;
  if (!catalog.data || !installed.data || !engine.data) return page(unreachable || <Loading label={t("title")} rows={4} />);

  const view = arrange(catalog.data, installed.data, engine.data, job?.kind === "activate" ? job.id : null);
  const { now } = view, model = "model" in now ? now.model : null;
  const busy = !!job, remote = now.kind === "remote", found = engine.data.found;

  const remove = async (m: Model) => {
    const size = diskSize(m.mine!.size_bytes, lang);
    if (!(await ask({ title: t("deleteTitle", { name: isolate(m.name) }), body: t(m.info ? "deleteCatalog" : "deleteImported", { size }), action: t("common:actions.delete"), danger: true }))) return;
    await removeModel(m.id, refresh);
    heading.current?.focus(); // the row and its menu are gone
  };
  const nameId = (m: Model) => `${uid}-${m.id}`;
  const stop = job?.stopping ? undefined : () => void stopModelJob();

  const startButton = (m: Model, primary = false) => (
    <Button size={primary ? "md" : "sm"} variant={primary ? "primary" : "secondary"} aria-describedby={nameId(m)}
      disabled={busy || !canRun(m, engine.data!)}
      // it moves to the top of the page to start: the person goes with it
      onClick={() => { void startModel(m.id, refresh); heading.current?.focus(); }}>{t("use")}</Button>
  );
  const more = (m: Model) => m.mine?.backend === "llama-server" && (
    <ToolMenu icon={MoreHorizontal} align="end" label={t("moreFor", { name: isolate(m.name) })} items={[m.mine.active
      ? { key: "blocked", icon: Trash2, label: t("deleteBlocked"), disabled: true, onSelect: () => undefined }
      : { key: "delete", icon: Trash2, label: t("common:actions.delete"), danger: true, disabled: busy, onSelect: () => void remove(m) }]} />
  );
  const work = (m: Model) => job?.kind === "download" && job.id === m.id && (
    <Working className="max-w-[560px]" label={jobStep(job.message, t, lang) ?? t("downloading")} value={job.progress} onStop={stop} />
  );
  const sorry = (m: Model) => trouble?.id === m.id && (trouble.error === null
    ? <p role="status" className="text-[0.8125rem] text-muted">{t("stopped")}</p>
    : <p role="alert" className="text-[0.8125rem] text-danger [overflow-wrap:anywhere]">{errorText(trouble.error, t)}</p>);
  const mark = (m: Model) => m.info?.recommended && <Badge tone="brass">{t("recommended")}</Badge>;
  const downloadRow = (m: Model, quiet?: boolean) => (
    <Item key={m.id} name={m.name} mark={mark(m)} note={work(m) || sorry(m)} actions={job?.id !== m.id && (
      <Button size="sm" variant={quiet ? "ghost" : "secondary"} disabled={busy} aria-label={t("downloadName", { name: m.name })} onClick={() => void getModel(m.id, refresh)}>{t("download")}</Button>
    )}>
      <About model={m} />
    </Item>
  );

  const head: { title: string; lead?: string } = now.kind === "answering" ? { title: t("answering", { name: isolate(now.model.name) }) }
    : now.kind === "starting" ? { title: t("starting", { name: isolate(now.model.name) }) }
    : now.kind === "remote" ? { title: t("remote"), lead: t("remoteHelp") }
    : now.kind === "stuck" ? { title: t("engineTitle"), lead: t("engineFix") }
    : now.kind === "empty" ? { title: t("noneYet"), lead: t("importHelp") }
    : now.model.mine ? { title: t("noneRunning"), lead: t("startOne") }
    : { title: t("noneYet"), lead: t("needOne") };
  const live = now.kind === "answering" || remote;

  return page(
    <>
      {unreachable && <div className="mb-5">{unreachable}</div>}
      <section {...nowBox} aria-labelledby={`${uid}-now`} className="border-b border-border pb-5">
        <div className="flex items-start gap-3">
          {live && <span aria-hidden className="mt-3 size-2 shrink-0 rounded-full bg-ok" />}
          <div className="min-w-0 flex-1">
            <h2 ref={heading} id={`${uid}-now`} tabIndex={-1} className="title-serif text-[1.5rem] leading-8 outline-none [overflow-wrap:anywhere]">{head.title}</h2>
            {head.lead && <p className="mt-1 max-w-[68ch] text-[0.875rem] leading-[1.3125rem] text-text-2">{head.lead}</p>}
          </div>
          {now.kind === "answering" && more(now.model)}
        </div>

        <div className={cn(live && "ps-5")}>
          {model && (
            <div className={cn(now.kind === "offer" ? "mt-4" : "mt-1")}>
              {now.kind === "offer" && (
                <h3 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-sans text-[1rem] font-semibold leading-6">
                  <span id={nameId(model)} dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{model.name}</span>{mark(model)}
                </h3>
              )}
              <About model={model} />
            </div>
          )}
          {now.kind === "offer" && now.model.info?.fits === false && <p className="mt-2 text-[0.8125rem] leading-5 text-brass-ink">{t("needsMemory")}</p>}
          {now.kind === "offer" && (job?.kind === "download" && job.id === now.model.id ? <div className="mt-4">{work(now.model)}</div> : (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {now.model.mine ? <>{startButton(now.model, true)}{more(now.model)}</> : (
                <Button disabled={busy} aria-describedby={nameId(now.model)} onClick={() => void getModel(now.model.id, refresh)}>{t(now.model.info?.fits ? "getAndUse" : "download")}</Button>
              )}
            </div>
          ))}
          {now.kind === "starting" && <Working className="mt-4 max-w-[560px]" label={t("loading")} value={job?.kind === "activate" ? job.progress : 0.1} />}
          {remote && <Link to="/settings/classroom" className="mt-4 inline-flex h-8 items-center rounded-control bg-fill px-3.5 text-sm font-medium hover:bg-fill-strong">{t("classSettings")}</Link>}
          {model && <div className="mt-2.5 text-[0.8125rem] leading-5 empty:hidden">{sorry(model)}</div>}

          <p className="mt-5 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[0.8125rem] leading-5 text-muted">
            {hw.data && (
              <>
                <span className="font-medium text-text-2">{t("youAreHere")}</span>
                <span className="tabular-nums">{t("ram", { free: num(hw.data.free_ram_gb, lang), total: num(hw.data.total_ram_gb, lang) })}</span>
                <span>{hw.data.gpus.length ? <bdi>{hw.data.gpus.map((g) => g.name).join(", ")}</bdi> : t("noGpu")}</span>
                <span>{t("tierName", { tier: t(`tier.${hw.data.tier}`) })}</span>
              </>
            )}
            {!found && now.kind !== "stuck" && <span className="text-danger">{t("engineMissing")}</span>}
          </p>
        </div>
      </section>

      {!importing && job?.kind === "import" && <Working className="mt-6" label={jobStep(job.message, t, lang) ?? t("copying")} value={job.progress} onStop={stop} />}
      {!importing && trouble?.kind === "import" && trouble.error !== null && <div className="mt-6"><Failed onRetry={() => setImporting(true)}>{errorText(trouble.error, t)}</Failed></div>}

      {view.mine.length > 0 && (
        <Group title={t(model?.mine ? "installedTitle" : "onComputer")}>
          <List label={t(model?.mine ? "installedTitle" : "onComputer")}>
            {view.mine.map((m) => (
              <Item key={m.id} id={nameId(m)} name={m.name} mark={mark(m)} note={sorry(m)} actions={<>{startButton(m)}{more(m)}</>}>
                <About model={m} />
              </Item>
            ))}
          </List>
        </Group>
      )}
      {view.fits.length > 0 && <Group title={t("catalogTitle")} help={found ? t("catalogHelp") : undefined}><List label={t("catalogTitle")}>{view.fits.map((m) => downloadRow(m))}</List></Group>}
      {view.tight.length > 0 && <Group title={t("needsGroup")} help={t("needsHelp")}><List label={t("needsGroup")}>{view.tight.map((m) => downloadRow(m, true))}</List></Group>}
    </>,
  );
}
