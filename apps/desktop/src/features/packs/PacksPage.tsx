import { FolderOpen, MoreHorizontal, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Failed, List, Loading, Page, PageBar, useConfirm, Working } from "@/components/page";
import { Segmented, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { Facts, Group, Item, linkClass } from "@/features/models/rows";
import { diskSize, errorText, jobStep, languageName } from "@/features/models/say";
import { BrowseDialog } from "./BrowseDialog";
import { packAbout, packName, useCatalog, useInstalled, useRefreshPacks, type CatalogPack, type InstalledPack } from "./hooks";
import { ImportPack } from "./ImportPack";
import { getPack, removePack, usePackJobs } from "./jobs";
import { isolate } from "@/lib/bidi";

/** Real articles kept on this computer for the assistant to quote: first the packs that are here, then the ones that
 *  can be downloaded, by language. A file from a USB stick is imported from the bar. */
export function PacksPage() {
  const { t, i18n } = useTranslation(["packs", "models", "common"]);
  const catalog = useCatalog(), installed = useInstalled(), refresh = useRefreshPacks();
  const jobs = usePackJobs((s) => s.jobs), errors = usePackJobs((s) => s.errors);
  const [filter, setFilter] = useState("all"), [importing, setImporting] = useState(false), [ask, asking] = useConfirm();
  const [browse, setBrowse] = useState<{ pack: InstalledPack; article: string | null } | null>(null);
  const [gone, setGone] = useState(false);
  const [params, setParams] = useSearchParams();
  const heading = useRef<HTMLHeadingElement>(null), uid = useId(), lang = i18n.language;
  const size = (bytes: number) => diskSize(bytes, lang, 1000);

  // a citation in chat links here: /packs?pack=<id>&article=<path>
  useEffect(() => {
    const id = params.get("pack");
    if (!id || !installed.data) return;
    const pack = installed.data.find((p) => p.id === id && !p.broken);
    if (pack) setBrowse({ pack, article: params.get("article") || null });
    setGone(!pack);
    setParams({}, { replace: true });
  }, [params, installed.data, setParams]);

  const page = (body: ReactNode) => (
    <Page bar={<PageBar title={t("title")}><ToolButton icon={FolderOpen} label={t("import")} showLabel onClick={() => setImporting(true)} /></PageBar>}>
      {body}
      {importing && <ImportPack refresh={refresh} onClose={() => setImporting(false)} />}
      {browse && <BrowseDialog pack={browse.pack} initialPath={browse.article} onClose={() => setBrowse(null)} />}
      {asking}
    </Page>
  );
  const unreachable = (catalog.isError || installed.isError) && <Failed onRetry={() => void refresh()} />;
  if (!catalog.data || !installed.data) return page(unreachable || <Loading label={t("title")} rows={5} />);

  const mine = installed.data;
  const used = mine.reduce((n, p) => n + (p.broken ? 0 : p.sizeBytes), 0);
  // the person's own language first, then the catalogue's order
  const languages = [...new Set(catalog.data.map((p) => p.language))].sort((a, b) => Number(lang.startsWith(b)) - Number(lang.startsWith(a)));
  const nameOfLanguage = (code: string) => catalog.data!.find((p) => p.language === code)?.language_name ?? languageName(code, lang);
  const gettable = catalog.data.filter((p) => !p.installed);
  const shownLanguages = languages.filter((l) => (filter === "all" || filter === l) && gettable.some((p) => p.language === l));
  const source = catalog.data.find((p) => p.license_url)?.license_url;
  const [before, after] = t("licence").split("CC BY-SA 4.0");

  const remove = async (p: InstalledPack) => {
    const name = p.broken ? p.filename : packName(p, t);
    const body = t(p.id.startsWith("local-") ? "removeImported" : "removeCatalog", { size: size(p.sizeBytes) });
    if (!(await ask({ title: t("removeTitle", { name: isolate(name) }), body, action: t("removeAction"), danger: true }))) return;
    if (await removePack(p.id, refresh)) heading.current?.focus(); // the row and its button are gone
  };

  const row = (p: InstalledPack) => {
    const name = p.broken ? p.filename : packName(p, t), id = `${uid}-${p.id}`, error = errors[p.id];
    return (
      <Item key={p.id} id={id} name={name} note={error && (
        <p role="alert" className="text-[0.8125rem] text-danger [overflow-wrap:anywhere]">{errorText(error, t)}</p>
      )} actions={p.broken ? (
        <Button size="sm" variant="secondary" aria-label={t("remove", { name })} onClick={() => void remove(p)}>{t("removeAction")}</Button>
      ) : (
        <>
          <Button size="sm" variant="secondary" aria-describedby={id} onClick={() => setBrowse({ pack: p, article: null })}>{t("browse")}</Button>
          <ToolMenu icon={MoreHorizontal} align="end" label={t("moreFor", { name: isolate(name) })} items={[{ key: "remove", icon: Trash2, label: t("removeAction"), danger: true, onSelect: () => void remove(p) }]} />
        </>
      )}>
        {p.broken ? <p className="mt-0.5 text-[0.8125rem] leading-[1.1875rem] text-danger">{t("broken")}</p> : (
          <Facts>
            {p.language && <span>{languageName(p.language, lang)}</span>}
            <span className="tabular-nums">{t("articles", { count: p.articles ?? 0 })}</span>
            <span className="tabular-nums">{size(p.sizeBytes)}</span>
          </Facts>
        )}
      </Item>
    );
  };

  const offer = (p: CatalogPack) => {
    const job = jobs[p.id], name = packName(p, t), note = `${uid}-${p.id}-space`;
    return (
      <Item key={p.id} name={name} level={filter === "all" ? "h4" : "h3"} end={<span className="shrink-0 text-[0.8125rem] tabular-nums text-muted">{size(p.size_bytes)}</span>}
        actions={!job && (
          <Button size="sm" variant="secondary" disabled={!p.fits} aria-label={t("download", { name })} aria-describedby={p.fits ? undefined : note} onClick={() => void getPack(p.id, refresh)}>{t("models:download")}</Button>
        )}
        note={job ? <Working className="max-w-[560px]" label={jobStep(job.message, t, lang, 1000) ?? t("downloading")} value={job.progress} />
          : errors[p.id] && <p role="alert" className="text-[0.8125rem] text-danger [overflow-wrap:anywhere]">{errorText(errors[p.id]!, t)}</p>}
      >
        <p className="mt-0.5 max-w-[72ch] text-[0.8125rem] leading-[1.1875rem] text-text-2"><bdi>{packAbout(p, t)}</bdi></p>
        {!p.fits && <p id={note} className="mt-1 text-[0.78125rem] leading-[1.125rem] text-brass-ink">{t("noSpace")}</p>}
      </Item>
    );
  };

  return page(
    <>
      {unreachable && <div className="mb-5">{unreachable}</div>}
      <p className="max-w-[72ch] text-[0.875rem] leading-[1.3125rem] text-text-2">{t("honesty")}</p>
      {gone && <p role="alert" className="mt-4 text-[0.84375rem] text-danger">{t("gone")}</p>}
      {!importing && jobs.import && <Working className="mt-6 max-w-[560px]" label={jobStep(jobs.import.message, t, lang, 1000) ?? t("importing")} value={jobs.import.progress} />}
      {!importing && errors.import && <div className="mt-6"><Failed onRetry={() => setImporting(true)}>{errorText(errors.import, t)}</Failed></div>}

      <section aria-label={t("installed")} className="mt-7">
        <div className="mb-2.5 flex min-h-tool items-center gap-3">
          <h2 ref={heading} tabIndex={-1} className="title-serif text-[1.0625rem] leading-6 outline-none">{t("installed")}</h2>
          {used > 0 && <span className="ms-auto text-[0.8125rem] tabular-nums text-muted">{t("diskUsed", { size: size(used) })}</span>}
        </div>
        {mine.length === 0 ? <p className="border-y border-border px-2 py-4 text-[0.84375rem] text-muted">{t("noneInstalled")}</p>
          : <List label={t("installed")}>{mine.map(row)}</List>}
      </section>

      <Group title={t("catalog")} action={languages.length > 1 && (
        <Segmented label={t("language")} value={filter} onChange={setFilter} options={[{ value: "all", label: t("allLanguages") }, ...languages.map((l) => ({ value: l, label: nameOfLanguage(l) }))]} />
      )}>
        {shownLanguages.length === 0 && <p className="border-y border-border px-2 py-4 text-[0.84375rem] text-muted">{t("allHere")}</p>}
        {shownLanguages.map((l) => (
          <div key={l} className="mt-5 first:mt-0">
            {filter === "all" && <h3 className="mb-1.5 px-2 font-sans text-[0.8125rem] font-semibold text-text-2"><bdi>{nameOfLanguage(l)}</bdi></h3>}
            <List label={nameOfLanguage(l)}>{gettable.filter((p) => p.language === l).map(offer)}</List>
          </div>
        ))}
        <p className="mt-4 text-[0.78125rem] leading-[1.125rem] text-muted">
          {after === undefined || !source ? t("licence") : <>{before}<a href={source} target="_blank" rel="noreferrer" className={linkClass}><bdi>CC BY-SA 4.0</bdi></a>{after}</>}
        </p>
      </Group>
    </>,
  );
}
