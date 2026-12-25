import { ArrowUp, Cpu } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ToolMenu } from "@/components/Menu";
import { Button } from "@/components/ui";
import { useWidth } from "@/lib/width";
import type { Model } from "@/features/models/ChooseModel";

/** One line to ask the library, as tall as what is typed. `onTyping` tells the page that asking is now the thing to do. */
export function Ask({ model, onTyping }: { model: Model; onTyping: (typing: boolean) => void }) {
  const { t } = useTranslation(["common", "chat"]);
  const navigate = useNavigate();
  const [question, setQuestion] = useState("");
  const box = useRef<HTMLTextAreaElement>(null), width = useWidth();
  const q = question.trim();
  const ask = (text: string) => { if (text) navigate(`/chat?mode=qa&q=${encodeURIComponent(text)}`); };
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(144, Math.max(36, el.scrollHeight))}px`;
  }, [question, width]); // a narrower window wraps the words again

  return (
    <div className="mt-4">
      <form
        className="flex items-end gap-2 rounded-[12px] bg-surface p-1.5 shadow-[0_0_0_1px_var(--border-strong)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--brass),0_0_0_5px_var(--brass-wash)]"
        onSubmit={(e) => { e.preventDefault(); ask(q); }}
      >
        <textarea
          ref={box} rows={1} dir="auto" value={question} aria-label={t("home.askLabel")} aria-describedby="ask-hint" placeholder={t("home.askPlaceholder")}
          onChange={(e) => { setQuestion(e.target.value); onTyping(!!e.target.value.trim()); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(q); } }}
          className="sd-bare block min-w-0 flex-1 resize-none border-0 bg-transparent px-2.5 py-1.5 text-[1rem] leading-6 shadow-none outline-none focus:shadow-none"
        />
        <Button type="submit" variant={q ? "primary" : "secondary"} className="h-9" disabled={!q}>{t("home.ask")}<ArrowUp aria-hidden /></Button>
      </form>
      {model.none ? <NoModel model={model} onChosen={() => setTimeout(() => box.current?.focus())} /> : <p id="ask-hint" className="mt-2 text-[0.8125rem] leading-[1.125rem] text-muted">{t("home.askHint")}</p>}
      <ul aria-label={t("home.suggestions")} className="mt-2 flex flex-wrap gap-2">
        {[t("chat:example1"), t("chat:example2"), t("chat:example3")].map((s) => (
          <li key={s}><button type="button" onClick={() => ask(s)} className="min-h-7 rounded-tool border border-border px-2.5 py-0.5 text-start text-[0.8125rem] text-text-2 transition-colors hover:border-border-strong hover:bg-fill hover:text-text">{s}</button></li>
        ))}
      </ul>
    </div>
  );
}

/** In place of the hint: why nothing can be answered, and the quiet way to fix it (the page keeps its one main button). */
function NoModel({ model, onChosen }: { model: Model; /** The menu that had the keyboard is gone: it goes back to the question. */ onChosen: () => void }) {
  const { t } = useTranslation(["common", "create"]);
  const navigate = useNavigate();
  const choose = t("create:assistant.chooseModel");
  return (
    <div className="mt-1 flex min-h-tool flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] leading-[1.125rem]">
      <p id="ask-hint" role="status" className="flex items-center gap-2"><Cpu aria-hidden className="size-4 shrink-0 text-brass-ink" />{model.loading ? t("create:assistant.modelLoading") : t("home.noModel")}</p>
      {!model.loading && (model.installed.length === 0
        ? <Button size="sm" variant="secondary" onClick={() => navigate("/models")}>{choose}</Button>
        : <ToolMenu label={choose} value={choose} className="h-7 bg-fill px-3 text-text hover:bg-fill-strong" items={[...model.installed.map((m) => ({ key: m.id, label: m.name, onSelect: () => { void model.use(m.id); onChosen(); } })), null, { key: "more", label: t("create:assistant.moreModels"), onSelect: () => navigate("/models") }]} />)}
      {model.error && !model.loading && <p role="alert" className="w-full text-danger [overflow-wrap:anywhere]">{t("create:assistant.modelFailed", { error: model.error })}</p>}
    </div>
  );
}
