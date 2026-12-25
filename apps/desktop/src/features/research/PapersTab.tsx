import * as Popover from "@radix-ui/react-popover";
import { ChevronDown, Search as SearchIcon, WifiOff, X } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "@/components/fields";
import { Empty, Loading } from "@/components/page";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { isolate } from "@/lib/bidi";
import { ResearchTabs } from "./ResearchFrame";
import { useKept } from "@/lib/kept";
import { databaseNames, doiOf, useConnected, usePaperSearch, useQueueActions, useWaits } from "./online";
import { PaperRows } from "./PaperRow";
import { Busy, linkClass, OnlineView, useHeldFocus, useOnce } from "./parts";
import { useSay } from "./say";
import type { OnlineStatus } from "./types";

/** Finds new papers in the free research databases. Only the search words leave the computer; documents never do. */
export function PapersTab() {
  const { t } = useTranslation("research");
  return <OnlineView label={t("tabs.papers")} off={() => t("papers.offBody")}>{(online) => <FindPapers online={online} />}</OnlineView>;
}

const NONE: string[] = [];

function FindPapers({ online }: { online: OnlineStatus }) {
  const { t, i18n } = useTranslation(["research", "common"]);
  const connected = useConnected(), say = useSay(), { search, run, stop } = usePaperSearch();
  const [text, setText] = useKept("words", "");
  const [off, setOff] = useKept("databases-off", NONE);
  const field = useRef<HTMLInputElement>(null), found = useHeldFocus<HTMLDivElement>();
  const words = text.trim(), doi = doiOf(words), asked = online.providers.map((p) => p.key).filter((k) => !off.includes(k));
  const go = (what: string) => {
    if (what.length < 2) field.current?.focus();
    else if ((asked.length || doiOf(what)) && !(search?.status === "running" && search.words === what)) void run(what, asked);
  };

  // null: every database, also one that is new by then
  const later = (what: string) => <Later key={what} words={what} providers={off.length ? asked : null} />;
  const again = search && <button type="button" onClick={() => go(search.words)} className={linkClass}>{t("papers.again")}</button>;
  const silent = search?.silent.length ? <p role="status" className="text-[0.8125rem] leading-5 text-muted">{t("papers.silent", { names: databaseNames(search.silent, online, i18n.language) })} {again}</p> : null;
  const result = () => {
    if (!search) return <Empty title={t("papers.startTitle")} body={t(connected ? "papers.startBody" : "papers.offlineBody")} />;
    const words = isolate(search.words);
    switch (search.status) {
      case "running": return <><Busy takeFocus key={search.since} since={search.since} label={t(doiOf(search.words) ? "papers.lookingUp" : "papers.searching", { words })} onStop={() => { stop(); field.current?.focus(); }} className="mb-4" /><Loading label={t("papers.results")} /></>;
      case "missing": return <div role="status"><Empty title={t("papers.notFound")} body={t("papers.notFoundHelp")} action={<Button variant="secondary" onClick={() => go(search.words)}>{t("common:actions.retry")}</Button>} /></div>;
      case "away": case "failed": return (
        <div role="alert"><Empty title={t(search.status === "away" ? "papers.away" : "papers.failed")} body={search.status === "away" ? t("papers.awayBody") : say(search.error)}
          action={<><Button variant="secondary" onClick={() => go(search.words)}>{t("common:actions.retry")}</Button>{connected && asked.length > 0 && !doiOf(search.words) && later(search.words)}</>} /></div>
      );
      default: return search.papers.length === 0 ? <div role="status"><Empty title={t("papers.none", { words })} body={t("papers.noneHelp")} action={silent} /></div> : (
        <>
          <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5">
            <div role="status" className="min-w-0"><h2 className="title-serif text-[1.0625rem] leading-6 [overflow-wrap:anywhere]">{t("papers.found", { count: search.papers.length, words })}</h2></div>{silent}
          </div>
          <PaperRows label={t("papers.results")} papers={search.papers} online={online} />
        </>
      );
    }
  };

  return (
    <>
      <form role="search" className="flex gap-2.5" onSubmit={(e) => { e.preventDefault(); go(words); }}>
        <div className="relative min-w-0 flex-1">
          <SearchIcon aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
          {/* an empty field goes the way of the interface, so that its hint does too */}
          <input ref={field} type="text" role="searchbox" dir={text ? "auto" : undefined} maxLength={300} aria-label={t("papers.search")} placeholder={t("papers.placeholder")} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setText(""); }} className="h-11 w-full rounded-control border border-border-strong bg-surface pe-11 ps-11 text-[1rem]" />
          {text && <button type="button" aria-label={t("common:actions.clear")} onClick={() => { setText(""); field.current?.focus(); }} className="absolute end-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-tool text-muted hover:bg-fill hover:text-text"><X aria-hidden className="size-4" /></button>}
        </div>
        <Button type="submit" size="lg" className="h-11 min-w-[104px]" disabled={!doi && asked.length === 0}>{t(doi ? "papers.lookupRun" : "papers.run")}</Button>
      </form>
      <div className="mt-1.5 flex min-h-7 flex-wrap items-center justify-between gap-x-6 text-[0.8125rem] leading-5 text-muted">
        {doi ? <span role="status">{t("papers.isDoi")}</span> : <Databases online={online} off={off} onChange={setOff} />}
        <span>{t("papers.privacy")}</span>
      </div>
      {!connected && (
        <div className="mt-3 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.84375rem] leading-5">
          <span role="status" className="flex items-center gap-2"><WifiOff aria-hidden className="size-4 shrink-0 text-muted" />{t("papers.offline")}</span>{words.length > 1 && !doi && asked.length > 0 && later(words)}
        </div>
      )}
      <div ref={found} className="mt-7">{result()}</div>
    </>
  );
}

/** The databases that are asked, as one quiet line that opens to the list. */
function Databases({ online, off, onChange }: { online: OnlineStatus; off: string[]; onChange: (off: string[]) => void }) {
  const { t, i18n } = useTranslation("research");
  const asked = online.providers.map((p) => p.key).filter((k) => !off.includes(k));
  return (
    <Popover.Root>
      <Popover.Trigger className="-mx-1.5 inline-flex min-h-7 min-w-0 items-center gap-1 rounded-tool px-1.5 text-start transition-colors hover:bg-fill hover:text-text data-[state=open]:bg-fill data-[state=open]:text-text">
        <span className={cn("min-w-0", !asked.length && "text-danger")}>{asked.length ? t("papers.databases", { names: databaseNames(asked, online, i18n.language) }) : t("papers.noDatabase")}</span><ChevronDown aria-hidden className="size-3.5 shrink-0" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={8} aria-label={t("papers.providers")} className="sd-menu z-50 min-w-[220px] rounded-[10px] bg-surface p-1.5 text-text shadow-float outline-none">
          {online.providers.map((p) => <Check key={p.key} checked={!off.includes(p.key)} onChange={(yes) => onChange(yes ? off.filter((k) => k !== p.key) : [...off, p.key])} className="rounded-tool px-2 text-[0.84375rem] hover:bg-fill">{p.label}</Check>)}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Lets a search wait for a connection, and says where it waits. */
function Later({ words, providers }: { words: string; providers: string[] | null }) {
  const { t } = useTranslation("research");
  const { setTab } = useContext(ResearchTabs);
  const queue = useQueueActions(), waits = useWaits(true), say = useSay(), once = useOnce(), box = useHeldFocus<HTMLSpanElement>();
  const [trouble, setTrouble] = useState("");
  const wait = () => void once("later", async () => {
    setTrouble("");
    try { await queue.add("search", { query: words, providers, limit: 10 }); } catch (e) { setTrouble(`${t("papers.notQueued")} ${say(e)}`); }
  });
  return (
    <span ref={box} className="contents">
      {waits(words) ? <span className="flex flex-wrap items-center gap-x-3 text-[0.84375rem] leading-8"><span role="status">{t("papers.waits")}</span><button type="button" onClick={() => setTab("queue")} className={linkClass}>{t("papers.openQueue")}</button></span>
        : <Button variant="secondary" onClick={wait}>{t("papers.searchLater")}</Button>}
      {trouble && <p role="alert" className="w-full text-[0.84375rem] leading-5 text-danger">{trouble}</p>}
    </span>
  );
}
