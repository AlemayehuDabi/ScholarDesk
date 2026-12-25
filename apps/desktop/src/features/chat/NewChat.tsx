import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { KINDS, type Kind, type KindInfo } from "./kinds";

/** The three ways to chat, side by side in the foot of the message box, each with what it does. */
export function Kinds({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) {
  const { t } = useTranslation("chat");
  const id = useId();
  return (
    <div role="radiogroup" aria-label={t("chatMode")} className="@container border-t border-border">
      <div className="grid cursor-default @min-[33.75rem]:grid-cols-3">
        {KINDS.map((k) => {
          const on = k.id === value;
          return (
            <label key={k.id} className={cn("group/kind relative cursor-pointer px-4 pb-4 pt-3 transition-colors hover:bg-fill @max-[33.6875rem]:pb-3 @max-[33.6875rem]:[&+label]:border-t @max-[33.6875rem]:[&+label]:border-border @min-[33.75rem]:[&+label]:border-s @min-[33.75rem]:[&+label]:border-border",
              "first:rounded-es-[12px] last:rounded-ee-[12px] has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brass",
              on && "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-brass @max-[33.6875rem]:before:inset-y-0 @max-[33.6875rem]:before:end-auto @max-[33.6875rem]:before:h-auto @max-[33.6875rem]:before:w-0.5")}>
              <input type="radio" name={id} checked={on} onChange={() => onChange(k.id)} aria-labelledby={`${id}-${k.id}`} aria-describedby={`${id}-${k.id}-what`} className="sr-only" />
              <span id={`${id}-${k.id}`} className={cn("flex items-center gap-2 text-[0.875rem] font-medium leading-5", on ? "text-text" : "text-text-2")}><k.icon aria-hidden className={cn("size-4 shrink-0", on ? "text-brass-ink" : "text-muted")} />{t(k.name)}</span>
              <span id={`${id}-${k.id}-what`} className="mt-1 block text-[0.8125rem] leading-[1.125rem] text-muted">{t(k.what)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

/** A chat before its first message: the question first, then what kind of answer it should get, then ways to start. */
export function NewChat({ kind, empty, canAsk, onExample, children }: {
  kind: KindInfo;
  /** There is nothing to ask about yet: no documents, or none that are ready. */
  empty: false | "empty" | "waiting";
  canAsk: boolean; onExample: (text: string) => void; children: ReactNode;
}) {
  const { t } = useTranslation("chat");
  const navigate = useNavigate();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-[47rem] flex-col justify-center px-5 pb-[clamp(1rem,16vh-5rem,9vh)] pt-[clamp(1.25rem,4vh,2rem)]">
        <h2 className="title-serif text-[1.9375rem] leading-[2.375rem] max-[1099px]:text-[1.6875rem] max-[1099px]:leading-[2.0625rem]">{t("heroTitle")}</h2>
        <div className="mt-5">{children}</div>
        {empty ? (
          <div role="status" className="mt-7 flex items-center gap-4 border-y border-border py-3.5">
            <p className="min-w-0 flex-1 text-[0.875rem] leading-[1.3125rem] text-text-2">{t(empty === "waiting" ? "docsWaiting" : "noDocs")}</p>
            <Button variant="secondary" onClick={() => navigate("/library")}>{t("openLibrary")}</Button>
          </div>
        ) : (
          <section aria-labelledby="examples" className="mt-7">
            <h3 id="examples" className="mb-1.5 font-sans text-[0.8125rem] font-semibold">{t("examples")}</h3>
            <ul className="divide-y divide-border border-y border-border">
              {kind.examples.map((key) => <li key={key}><button type="button" disabled={!canAsk} onClick={() => onExample(t(key))} className="w-full px-1 py-2.5 text-start text-[0.875rem] leading-5 text-text-2 transition-colors hover:bg-fill hover:text-text">{t(key)}</button></li>)}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
