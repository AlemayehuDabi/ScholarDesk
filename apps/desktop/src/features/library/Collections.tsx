import { MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { inputClass } from "@/components/fields";
import { ToolMenu, type MenuItems } from "@/components/Menu";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isolate } from "@/lib/bidi";
import type { Collection } from "./hooks";

interface Shelf {
  /** How many documents the whole library holds; nothing until it is loaded. */
  all: number | undefined;
  collections: Collection[];
  /** The open collection, or null for all documents. */
  open: Collection | null;
  onOpen: (id: string | null) => void;
  onDelete: (c: Collection) => void;
}

/** The name of a new collection, typed in place. Enter makes it, Esc leaves. */
export function NewCollection({ onDone, className }: { onDone: (made: Collection | null) => void; className?: string }) {
  const { t } = useTranslation("library");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const make = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    try { onDone(unwrap(await (await api()).POST("/api/v1/collections", { body: { name: name.trim(), project_id: null } })) as unknown as Collection); }
    catch { setFailed(true); setBusy(false); }
  };
  return (
    <form className={cn("flex flex-wrap items-center gap-1.5", className)} onSubmit={(e) => { e.preventDefault(); void make(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); if (!busy) onDone(null); } }}>
      <input autoFocus dir="auto" maxLength={120} aria-label={t("collectionName")} placeholder={t("collectionName")} value={name} onChange={(e) => setName(e.target.value)} className={cn(inputClass, "h-tool flex-[1_1_100%] px-2.5 text-[0.84375rem]")} />
      <Button type="submit" size="sm" variant="secondary" disabled={!name.trim() || busy}>{t("create")}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDone(null)}>{t("common:actions.cancel")}</Button>
      {failed && <p role="alert" className="w-full text-[0.78125rem] leading-[1.125rem] text-danger">{t("createFailed")}</p>}
    </form>
  );
}

/** The collections beside the documents, all documents first. A name that is too long for one line takes a second. */
export function Collections({ all, collections, open, naming, failed, onOpen, onDelete, onNaming, onMade, onRetry }: Shelf & {
  naming: boolean; failed: boolean; onNaming: (on: boolean) => void; onMade: (c: Collection | null) => void; onRetry: () => void;
}) {
  const { t } = useTranslation("library");
  const plus = useRef<HTMLButtonElement>(null), was = useRef(naming);
  useEffect(() => { if (was.current && !naming) plus.current?.focus(); was.current = naming; }, [naming]); // back from the field to the button it came from
  const row = (on: boolean) => cn("flex min-h-8 w-full items-start gap-2 rounded-tool py-1.5 pe-2 ps-2.5 text-start text-[0.84375rem] leading-5 transition-colors", on ? "bg-accent-wash font-medium text-accent-wash-ink" : "text-text-2 hover:bg-fill hover:text-text");
  const named = (name: string, n: number) => `${name}, ${t("count", { count: n })}`;
  const count = "ms-auto shrink-0 ps-1 text-[0.78125rem] font-normal tabular-nums text-muted";
  return (
    <nav aria-label={t("collections")} className="flex w-list shrink-0 flex-col overflow-y-auto border-e border-border bg-surface px-2 pt-3">
      <button type="button" data-collection="" aria-current={!open || undefined} aria-label={all === undefined ? undefined : named(t("allDocuments"), all)} onClick={() => onOpen(null)} className={row(!open)}>{t("allDocuments")}<span className={count}>{all}</span></button>
      <h2 className="px-2.5 pb-1 pt-4 font-sans text-[0.78125rem] font-normal leading-[1.125rem] text-muted">{t("collections")}</h2>
      {failed && <p role="alert" className="px-2.5 py-1 text-[0.8125rem] leading-[1.125rem] text-text-2">{t("collectionsFailed")} <button type="button" onClick={onRetry} className="underline decoration-border-strong underline-offset-[3px] hover:text-text">{t("common:actions.retry")}</button></p>}
      <ul className="space-y-0.5">
        {collections.map((c) => (
          <li key={c.id} className="group relative">
            <button type="button" data-collection={c.id} aria-current={c.id === open?.id || undefined} aria-label={named(c.name, c.doc_count)} title={c.name} onClick={() => onOpen(c.id)} className={row(c.id === open?.id)}>
              {/* its own reading direction, the page's side: a second line starts under the first */}
              <span dir="auto" className="line-clamp-2 min-w-0 [overflow-wrap:anywhere] [text-align:-webkit-match-parent]">{c.name}</span>
              {/* the menu takes the place of the number while the pointer or the keyboard is here */}
              <span className={cn(count, "group-focus-within:invisible group-hover:invisible group-has-[[data-state=open]]:invisible")}>{c.doc_count}</span>
            </button>
            <span role="group" aria-label={c.name} className="absolute end-0.5 top-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-[[data-state=open]]:opacity-100">
              <ToolMenu icon={MoreHorizontal} label={t("common:actions.more")} align="end" className="size-7" items={[{ key: "delete", label: t("deleteCollection.action"), icon: Trash2, danger: true, onSelect: () => onDelete(c) }]} />
            </span>
          </li>
        ))}
      </ul>
      {/* after the last one, and always in view when there are many */}
      <div className="sticky bottom-0 bg-surface pb-3 pt-0.5">
        {naming ? <NewCollection onDone={onMade} className="px-0.5 pt-1" />
          : <button ref={plus} type="button" onClick={() => onNaming(true)} className={cn(row(false), "items-center text-muted [&_svg]:size-4")}><Plus aria-hidden className="shrink-0" />{t("newCollection")}</button>}
      </div>
    </nav>
  );
}

/** The same choice and the same actions as one menu above the documents, where there is no room for the column. */
export function CollectionMenu({ all, collections, open, onOpen, onDelete, onNew }: Shelf & { onNew: () => void }) {
  const { t } = useTranslation("library");
  const name = open?.name ?? t("allDocuments"), counted = (x: string, n: number | undefined) => (n === undefined ? x : `${isolate(x)} (${n})`);
  const items: MenuItems = [
    { key: "all", label: counted(t("allDocuments"), all), checked: !open, onSelect: () => onOpen(null) },
    ...collections.map((c) => ({ key: c.id, label: counted(c.name, c.doc_count), checked: c.id === open?.id, onSelect: () => onOpen(c.id) })),
    null,
    { key: "new", label: t("newCollection"), icon: Plus, onSelect: onNew },
    ...(open ? [{ key: "delete", label: t("deleteCollection.action"), icon: Trash2, danger: true, onSelect: () => onDelete(open) }] : []),
  ];
  return <ToolMenu label={`${t("collections")}: ${name}`} value={<span dir="auto">{name}</span>} items={items} className="-ms-2.5 min-w-0 max-w-full shrink text-[0.84375rem]" />;
}
