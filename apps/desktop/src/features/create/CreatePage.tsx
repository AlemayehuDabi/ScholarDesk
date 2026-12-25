import { useQueryClient } from "@tanstack/react-query";
import { FileText, MoreHorizontal, Presentation, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Empty, Failed, Page, PageBar, useConfirm } from "@/components/page";
import { Button, SectionHead } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { when } from "@/lib/when";
import { useDocuments, type DocSummary } from "./hooks";
import { MiniPage, MiniSlide, PALETTES } from "./minis";
import { reason } from "./useDocumentSession";
import { WorkPicture } from "./WorkPicture";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(212px,1fr))] gap-x-5 gap-y-7";

/** Create: the two things that can be made, then what was made already, newest first. */
export function CreatePage() {
  const { t } = useTranslation("create");
  const documents = useDocuments(), qc = useQueryClient();
  const [ask, asking] = useConfirm();
  const [trouble, setTrouble] = useState<{ work: DocSummary; why: string } | null>(null);
  const [going, setGoing] = useState<string[]>([]); // being deleted: not to be asked for twice
  const make = useRef<HTMLElement>(null), list = useRef<HTMLUListElement>(null), gone = useRef(-1);
  const works = useMemo(() => [...(documents.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at)), [documents.data]);

  // The keyboard was on what is deleted now: it goes on from the one that took its place, or from the start when none is left.
  useEffect(() => {
    if (gone.current < 0) return;
    const left = list.current?.querySelectorAll("a");
    if (document.activeElement === document.body) (left?.[Math.min(gone.current, left.length - 1)] ?? make.current?.querySelector("button"))?.focus();
    gone.current = -1;
  }, [works]);

  const erase = async (work: DocSummary) => {
    setTrouble(null);
    setGoing((ids) => [...ids, work.id]);
    try {
      unwrap(await (await api()).DELETE("/api/v1/documents/{doc_id}", { params: { path: { doc_id: work.id } } }));
      gone.current = works.findIndex((x) => x.id === work.id);
      qc.setQueryData<DocSummary[]>(["documents"], (all) => all?.filter((x) => x.id !== work.id));
      void qc.invalidateQueries({ queryKey: ["documents"] });
    } catch (e) { setTrouble({ work, why: reason(e, t) }); }
    finally { setGoing((ids) => ids.filter((x) => x !== work.id)); }
  };
  const remove = async (work: DocSummary) => { if (await ask({ title: t("hub.deleteTitle", { title: work.title }), body: t("hub.deleteBody"), action: t("common:actions.delete"), danger: true })) await erase(work); };

  return (
    <Page bar={<PageBar title={t("common:nav.create")} />}>
      <section ref={make} aria-label={t("hub.title")} className="grid grid-cols-2 gap-4"><MakeSlides /><MakePages /></section>
      <SectionHead title={t("hub.yours")} action={works.length > 0 && t("hub.savedHere")} className="mt-8" />
      {/* stays in view: the work that was not deleted may be far down the list */}
      {trouble && <div className="sticky top-0 z-20 -mt-2 mb-2 bg-bg py-2"><Failed onRetry={() => void erase(trouble.work)}>{t("hub.deleteFailed", { title: trouble.work.title })} {trouble.why}</Failed></div>}
      {documents.isError && !documents.data ? <Failed onRetry={() => void documents.refetch()} />
        : documents.isLoading ? <div role="status" aria-label={t("hub.loading")} className={cn("sd-late", GRID)}>{Array.from({ length: 4 }, (_, i) => <i key={i} aria-hidden className="block aspect-[16/11] rounded-[10px] bg-fill" />)}</div>
        : works.length === 0 ? <Empty title={t("hub.none")} body={t("hub.noneHelp")} className="py-12" />
        : <ul ref={list} aria-label={t("hub.yours")} className={GRID}>{works.map((w) => <Work key={w.id} work={w} going={going.includes(w.id)} onDelete={() => void remove(w)} />)}</ul>}
      {asking}
    </Page>
  );
}

/** One of the two things to make. The whole of it opens the setup screen; the button is what the keyboard reaches. */
function Make({ kind, className, children }: { kind: "presentation" | "document"; className: string; children: ReactNode }) {
  const { t } = useTranslation("create");
  const navigate = useNavigate();
  return (
    // at least this tall: with larger text it grows rather than squeezing the button
    <section className={cn("relative flex min-h-[232px] overflow-hidden rounded-2xl max-[1099px]:min-h-[212px]", className)}>
      <div className="flex w-min min-w-[45%] shrink-0 flex-col items-start py-6 ps-6">
        <h2 className="title-serif text-[1.625rem] leading-8 text-inherit">{t(`kinds.${kind}`)}</h2>
        <p className="mb-4 mt-1 text-balance text-[0.875rem] leading-5 text-inherit opacity-80">{t(`hub.${kind}.body`)}</p>
        <Button size="lg" onClick={() => navigate(`/create/new/${kind}`)} className="mt-auto shrink-0 px-4 text-[0.90625rem] after:absolute after:inset-0">{t(`hub.${kind}.cta`)}</Button>
      </div>
      <div aria-hidden className="sd-made pointer-events-none relative min-w-0 flex-1">{children}</div>
    </section>
  );
}

function MakeSlides() {
  const { t } = useTranslation("create");
  return (
    <Make kind="presentation" className="sd-binding bg-binding text-binding-text">
      <MiniSlide p={PALETTES.boldPitch} s={{ t: "title", title: t("hub.sample.pitchTitle"), sub: t("hub.sample.pitchSub") }} />
      <MiniSlide p={PALETTES.modern} s={{ t: "bullets", title: t("hub.sample.howTitle"), items: [t("hub.sample.how1"), t("hub.sample.how2"), t("hub.sample.how3")] }} />
      <MiniSlide p={PALETTES.obsidian} s={{ t: "title", title: t("hub.sample.lessonTitle"), sub: t("hub.sample.lessonSub") }} />
    </Make>
  );
}

function MakePages() {
  const { t } = useTranslation("create");
  return (
    <Make kind="document" className="bg-desk">
      <MiniPage v="text" title={t("templates.essay.label")} />
      <MiniPage v="lab" title={t("templates.lab_report.label")} />
      <MiniPage v="report" title={t("hub.sample.reportTitle")} />
    </Make>
  );
}

/** A piece of work: its picture, its title, what it is and when it was changed. */
function Work({ work, going, onDelete }: { work: DocSummary; going: boolean; onDelete: () => void }) {
  const { t, i18n } = useTranslation("create");
  const navigate = useNavigate();
  const slides = work.kind === "slides", to = `/create/${work.id}`;
  return (
    <li aria-busy={going || undefined} className={cn("group relative min-w-0 rounded-[10px] outline-offset-4 transition-opacity has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-brass", going && "pointer-events-none opacity-50")}>
      <WorkPicture work={work} />
      <div className="mt-2.5 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <Link to={to} dir="auto" title={work.title} className="sd-bare -me-3 line-clamp-2 pe-3 text-[0.90625rem] font-medium leading-5 [overflow-wrap:anywhere] [text-align:-webkit-match-parent] after:absolute after:inset-0">{work.title}</Link>
          <p className="mt-0.5 flex gap-2.5 text-[0.8125rem] leading-[1.125rem] text-muted"><span>{slides ? t("kinds.presentation") : t(`docKind.${work.kind}`)}</span><time dateTime={work.updated_at}>{when(work.updated_at, i18n.language)}</time></p>
        </div>
        <div role="group" aria-label={work.title} className="relative z-10 -me-1.5 -mt-1.5">
          <ToolMenu icon={MoreHorizontal} label={t("common:actions.more")} align="end" items={[
            { key: "open", label: t("gallery.open"), icon: slides ? Presentation : FileText, onSelect: () => navigate(to) }, null,
            { key: "delete", label: t("common:actions.delete"), icon: Trash2, danger: true, disabled: going, onSelect: onDelete },
          ]} />
        </div>
      </div>
    </li>
  );
}
