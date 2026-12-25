import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { Words } from "@/editor/Words";
import type { Document } from "@/lib/document";
import { directionFor } from "@/lib/i18n";
import { TopBar } from "../slides/TopBar";
import type { Look, Printed } from "./printed";

/** The sheet that a document is written on. The title, the names under it and the list of sources stand where the export
 *  prints them; the text (`children`) goes between them. */
export function Paper({ doc, look, printed, editable, onTitle, onText, onBlank, children }: {
  doc: Document;
  /** Undefined while it is on its way, null when it did not come: the page is plain then. */
  look: Look | null | undefined; printed: Printed | null; editable: boolean;
  onTitle: (title: string) => void;
  /** Enter in the title: go on in the text. */
  onText: () => void;
  /** A click on the empty paper around the text. */
  onBlank: (at: { x: number; y: number }) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation("create");
  const by = printed?.byline ?? doc.authors?.join(", ");
  return (
    <div className="sd-doc" lang={doc.language} dir={directionFor(doc.language)} data-waiting={look === undefined || undefined} data-light={look?.light !== false || undefined}
      onMouseDown={(e) => { if (e.target === e.currentTarget && e.button === 0) { e.preventDefault(); onBlank({ x: e.clientX, y: e.clientY }); } }}>
      {look && <style>{look.css}</style>}
      <header className="cover">
        <h1><Words label={t("editor.pageTitle")} hint={t("studio.untitledDoc")} value={doc.title} disabled={!editable} onChange={onTitle} onEnter={onText} /></h1>
        {doc.subtitle && <div dir="auto" className="subtitle">{doc.subtitle}</div>}
        {by && <div dir="auto" className="authors">{by}</div>}
      </header>
      {children}
      {printed?.references && (
        <section className="references">
          <h2 className="sec">{printed.references.title}</h2>
          <ol className="refs">{printed.references.items.map((parts, i) => <li key={i}>{parts.map((p, j) => (p.kind === "title" ? <i key={j}>{p.text}</i> : <span key={j} className={p.kind === "label" ? "label" : undefined}>{p.text}</span>))}</li>)}</ol>
        </section>
      )}
    </div>
  );
}

const Lines = ({ n }: { n: number }) => <>{Array.from({ length: n }, (_, i) => <i key={i} className="mt-3 block h-3 rounded-full bg-fill-strong" style={{ width: i === n - 1 ? "57%" : `${100 - ((i * 7) % 12)}%` }} />)}</>;

/** A document while it is being opened: its shape, or why it did not open. */
export function OpeningDocument({ failed, onRetry }: { failed: string | null; onRetry: () => void }) {
  const { t } = useTranslation("create");
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      {failed ? (
        <div role="alert" className="grid min-h-0 flex-1 place-items-center bg-desk p-6 pb-20 text-center">
          <div><h1 className="title-serif text-[1.5rem] leading-tight">{t("editor.notOpened")}</h1><Button className="mt-5" onClick={onRetry}>{t("slide.tryAgain")}</Button></div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div aria-hidden className="w-list shrink-0 border-e border-border bg-surface px-4 pt-14">{[70, 52, 84, 60].map((w) => <i key={w} className="mb-4 block h-2.5 rounded-full bg-fill" style={{ width: `${w}%` }} />)}</div>
          <div className="sd-doc-desk min-w-0 flex-1 overflow-hidden bg-desk">
            <p role="status" className="sr-only">{t("editor.opening")}</p>
            <div aria-hidden className="sd-doc"><div className="sd-late"><i className="block h-9 w-3/4 rounded-lg bg-fill-strong" /><div className="h-10" /><i className="block h-5 w-1/3 rounded bg-fill-strong" /><Lines n={4} /><div className="h-9" /><i className="block h-5 w-1/4 rounded bg-fill-strong" /><Lines n={6} /></div></div>
          </div>
        </div>
      )}
    </div>
  );
}
