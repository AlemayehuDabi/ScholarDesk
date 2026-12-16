import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquarePlus, Send, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Button, Card } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { splitCitations, citationLink, type Citation } from "@/lib/citations";
import { useInstalled } from "../models/hooks";
import { useCollections, useDocs } from "../library/hooks";

interface Message { id: string; role: string; content: string; citations?: Citation[] }
interface ChatData { id: string; title: string; mode?: string; messages: Message[] }

export function ChatPage() {
  const { t } = useTranslation("chat");
  const { chatId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const installed = useInstalled();
  const job = useJob();
  const [search] = useSearchParams();
  const [mode, setMode] = useState<"free" | "qa" | "tutor">(search.get("mode") === "qa" ? "qa" : search.get("mode") === "tutor" ? "tutor" : "free");
  const [scopeKey, setScopeKey] = useState<string>(search.get("doc") ? `doc:${search.get("doc")}` : search.get("collection") ? `col:${search.get("collection")}` : "all");
  const collections = useCollections();
  const libraryDocs = useDocs(null);
  const packs = useQuery({ queryKey: ["packs-installed"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/installed")) as unknown as { id: string; broken: boolean }[] });
  const hasPacks = (packs.data ?? []).some((p) => !p.broken);
  const [withPacks, setWithPacks] = useState(false);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null); // the user's message while the reply streams
  const bottom = useRef<HTMLDivElement>(null);

  const chats = useQuery({ queryKey: ["chats"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats", { params: { query: {} } })) as { id: string; title: string }[] });
  const chat = useQuery({
    queryKey: ["chat", chatId], enabled: !!chatId,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats/{chat_id}", { params: { path: { chat_id: chatId! } } })) as unknown as ChatData,
  });
  const hasModel = installed.data?.some((m) => m.active) ?? false;
  const streaming = job.state.status === "running";

  useEffect(() => { bottom.current?.scrollIntoView?.({ block: "end" }); }, [chat.data?.messages.length, job.state.text]);

  const newChat = async () => {
    const base: Record<string, unknown> = scopeKey.startsWith("doc:") ? { doc_id: scopeKey.slice(4) } : scopeKey.startsWith("col:") ? { collection_id: scopeKey.slice(4) } : {};
    const scope = scopeKey === "packs" ? { pack_ids: ["*"], library: false } : withPacks ? { ...base, pack_ids: ["*"] } : base;
    const c = unwrap(await (await api()).POST("/api/v1/chats", { body: { mode, scope, title: null, project_id: null } })) as unknown as ChatData;
    await qc.invalidateQueries({ queryKey: ["chats"] });
    navigate(`/chat/${c.id}`);
    return c.id;
  };

  const send = async (text: string) => {
    const body = text.trim();
    if (!body || streaming) return;
    setInput("");
    const id = chatId ?? (await newChat());
    setPending(body);
    await job.run(async () =>
      unwrap(await (await api()).POST("/api/v1/chats/{chat_id}/messages", { params: { path: { chat_id: id } }, body: { text: body } })).jobId,
    );
    setPending(null);
    await qc.invalidateQueries({ queryKey: ["chat", id] });
    await qc.invalidateQueries({ queryKey: ["chats"] });
  };

  const remove = async (id: string) => {
    await (await api()).DELETE("/api/v1/chats/{chat_id}", { params: { path: { chat_id: id } } });
    await qc.invalidateQueries({ queryKey: ["chats"] });
    if (id === chatId) navigate("/chat");
  };

  const messages = chat.data?.messages ?? [];
  const examples = [t("example1"), t("example2"), t("example3")];
  return (
    <div className="flex h-full">
      <aside aria-label={t("history")} className="hidden w-60 shrink-0 flex-col border-e border-border md:flex">
        <div className="p-3">
          <Button variant="secondary" className="w-full" onClick={() => navigate("/chat")}>
            <MessageSquarePlus className="size-4" aria-hidden /> {t("newChat")}
          </Button>
        </div>
        <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
          {chats.data?.map((c) => (
            <li key={c.id} className="group flex items-center">
              <Link to={`/chat/${c.id}`} className={cn("min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 text-sm text-text-2 hover:bg-surface-2", c.id === chatId && "border border-border bg-surface font-medium text-text")}>
                {c.title}
              </Link>
              <button type="button" aria-label={`${t("deleteChat")}: ${c.title}`} className="p-1 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100" onClick={() => void remove(c.id)}>
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {!hasModel && installed.isSuccess && (
          <div role="alert" className="flex items-center gap-3 border-b border-brass-rule bg-brass-wash px-5 py-2 text-sm">
            {t("noModel")} <Link to="/models" className="font-medium text-brass-ink underline">{t("chooseModel")}</Link>
          </div>
        )}
        {!chatId && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-2.5 text-sm">
            <div role="radiogroup" aria-label={t("title")} className="inline-flex gap-0.5 rounded-lg border border-border bg-surface-2 p-[3px]">
              {([["free", "modeFree"], ["qa", "modeDocs"], ["tutor", "modeTutor"]] as const).map(([m, key]) => (
                <button
                  key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
                  className={cn("h-7 rounded-md px-3 text-[13px] transition-colors", mode === m ? "bg-surface font-medium text-text shadow-raised" : "text-muted hover:text-text")}
                >
                  {t(key)}
                </button>
              ))}
            </div>
            {mode !== "free" && (
              <label className="flex items-center gap-2">
                <span className="text-muted">{t("scope")}</span>
                <select value={scopeKey} onChange={(e) => setScopeKey(e.target.value)} className="h-8 rounded-lg border border-border-strong bg-surface px-2">
                  <option value="all">{t("scopeAll")}</option>
                  {hasPacks && <option value="packs">{t("scopePacks")}</option>}
                  {collections.data?.map((c) => <option key={c.id} value={`col:${c.id}`}>{t("scopeCollection", { name: c.name })}</option>)}
                  {libraryDocs.data?.filter((d) => d.status === "ready").map((d) => <option key={d.id} value={`doc:${d.id}`}>{t("scopeDoc", { name: d.title })}</option>)}
                </select>
              </label>
            )}
            {mode !== "free" && hasPacks && scopeKey !== "packs" && (
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={withPacks} onChange={(e) => setWithPacks(e.target.checked)} />{t("alsoPacks")}</label>
            )}
            {mode !== "free" && libraryDocs.isSuccess && libraryDocs.data.length === 0 && <span className="text-muted">{t("noDocsYet")}</span>}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-[720px] space-y-6" aria-live="polite">
            {messages.length === 0 && !pending && (
              <div className="py-16 text-center">
                <p className="title-serif mb-6 text-[1.4rem] text-text-2">{t("empty")}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {examples.map((ex) => (
                    <Button key={ex} variant="secondary" size="sm" disabled={!hasModel} onClick={() => void send(ex)}>{ex}</Button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => <Bubble key={m.id} role={m.role} text={m.content} citations={m.citations} />)}
            {pending && <Bubble role="user" text={pending} />}
            {streaming && <Bubble role="assistant" text={job.state.text || t("thinking")} muted={!job.state.text} />}
            {job.state.status === "error" && <Card role="alert" className="border-danger bg-danger-wash text-danger">{t("failed", { error: job.state.error })}</Card>}
            <div ref={bottom} />
          </div>
        </div>
        <form
          className="px-6 pb-5 pt-2"
          onSubmit={(e) => { e.preventDefault(); void send(input); }}
        >
          <div className="mx-auto flex max-w-[720px] items-end gap-2 rounded-2xl border border-border-strong bg-surface p-2 shadow-raised focus-within:border-brass focus-within:shadow-[0_0_0_3px_var(--brass-wash)]">
            <textarea
              aria-label={t("messageLabel")} placeholder={t("placeholder")} rows={2} value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              className="min-h-12 flex-1 resize-none border-0 bg-transparent px-2.5 py-2 text-[15px] shadow-none outline-none focus:shadow-none focus:outline-none"
            />
            {streaming ? (
              <Button variant="secondary" onClick={() => void job.cancel()}><Square className="size-4" aria-hidden />{t("stop")}</Button>
            ) : (
              <Button type="submit" disabled={!input.trim() || !hasModel}><Send className="size-4 rtl:scale-x-[-1]" aria-hidden />{t("send")}</Button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}

function Bubble({ role, text, muted, citations }: { role: string; text: string; muted?: boolean; citations?: Citation[] }) {
  const { t } = useTranslation("chat");
  const mine = role === "user";
  const cites = citations ?? [];
  const byN = new Map(cites.map((c) => [c.n, c]));
  const segments = cites.length ? splitCitations(text, new Set(byN.keys())) : null;
  if (mine) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed">
          <span className="sr-only">{t("you")}: </span>{text}
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3">
      <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-md bg-binding text-brass" aria-hidden><BookMark /></span>
      <div className={cn("read min-w-0 flex-1 whitespace-pre-wrap text-[1.15rem]", muted && "text-muted")}>
        <div className="mb-1 font-sans text-[13px] font-medium text-muted">{t("assistant")}</div>
        {segments
          ? segments.map((seg, i) => seg.kind === "text" ? <span key={i}>{seg.text}</span> : <CitationChip key={i} c={byN.get(seg.n)!} compact />)
          : text}
        {cites.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3 font-sans" aria-label={t("sources")}>
            <span className="text-xs text-muted">{t("sources")}:</span>
            {cites.map((c) => <CitationChip key={c.n} c={c} />)}
          </div>
        )}
      </div>
    </div>
  );
}

/** The small bookmark glyph that marks the assistant. */
function BookMark() {
  return (
    <svg viewBox="0 0 12 14" className="h-3.5 w-3" fill="currentColor"><path d="M1 0h10v14l-5-3.5L1 14z" /></svg>
  );
}

/** A citation chip: clicking opens the source at the exact page with the passage highlighted. */
function CitationChip({ c, compact }: { c: Citation; compact?: boolean }) {
  const { t } = useTranslation("chat");
  const inferred = Boolean((c as Citation & { inferred?: boolean }).inferred);
  return (
    <Link
      to={citationLink(c)} aria-label={t("openSource", { label: c.label, title: c.title })} title={`${c.title}${c.label ? ` · ${c.label}` : ""}`}
      className={cn("inline-flex items-center rounded border border-brass-rule bg-brass-wash px-1.5 font-sans text-xs font-medium text-brass-ink no-underline hover:border-brass", compact ? "mx-0.5 align-baseline" : "py-0.5", inferred && "border-dashed")}
    >
      {compact ? c.n : `${c.n} · ${c.title}${c.label ? ` · ${c.label}` : ""}`}
    </Link>
  );
}
