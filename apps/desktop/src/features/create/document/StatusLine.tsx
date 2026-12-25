import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** The quiet line under the page: how much is written, and at the end what the page wants to say about itself. */
export function StatusLine({ words, target, children }: { words: number; target: number | null; children?: ReactNode }) {
  const { t, i18n } = useTranslation("create");
  const print = (n: number) => new Intl.NumberFormat(i18n.language, { numberingSystem: "latn" }).format(n);
  return (
    <div className="flex h-status shrink-0 items-center gap-3 border-t border-border bg-surface px-4 text-[0.78125rem] text-muted">
      <span className="shrink-0 tabular-nums">{target ? t("editor.wordsOf", { done: print(words), target: print(target) }) : t("editor.words", { count: words })}</span>
      {target ? <span aria-hidden className="h-1 w-20 shrink-0 overflow-hidden rounded-full bg-fill-strong"><span className="block h-full rounded-full bg-brass transition-[width] duration-200" style={{ width: `${Math.min(100, (words / target) * 100)}%` }} /></span> : null}
      {children && <div className="ms-auto flex min-w-0 items-center gap-2">{children}</div>}
    </div>
  );
}
