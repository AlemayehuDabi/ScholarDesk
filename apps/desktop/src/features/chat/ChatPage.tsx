import { Select } from "@/components/Select";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, BookOpenText, Check, Copy, Lightbulb, MessageCircle, MessageSquarePlus, Search, Square, Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RightPanel } from "@/components/RightPanel";
import { Badge, Button, Card } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useJob } from "@/lib/jobs";
import { splitCitations, citationLink, type Citation } from "@/lib/citations";
import { useInstalled } from "../models/hooks";
import { useCollections, useDocs } from "../library/hooks";

interface Message { id: string; role: string; content: string; citations?: Citation[] }
interface ChatData { id: string; title: string; mode?: string; messages: Message[] }
interface ChatSummary { id: string; title: string; mode?: string; created_at?: string }

const MODES = [["free", "modeFree", MessageCircle], ["qa", "modeDocs", BookOpenText], ["tutor", "modeTutor", Lightbulb]] as const satisfies readonly (readonly ["free" | "qa" | "tutor", string, LucideIcon])[];

/** Which part of the history a conversation belongs to, by its creation date. */
function bucket(iso: string | undefined, now: Date): "today" | "week" | "earlier" {
  if (!iso) return "earlier";
  const age = (now.getTime() - new Date(iso).getTime()) / 86_400_000;
  return age < 1 ? "today" : age < 7 ? "week" : "earlier";
}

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

  const chats = useQuery({ queryKey: ["chats"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats", { params: { query: {} } })) as unknown as ChatSummary[] });
  const chat = useQuery({
    queryKey: ["chat", chatId], enabled: !!chatId,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats/{chat_id}", { params: { path: { chat_id: chatId! } } })) as unknown as ChatData,
  });
  const hasModel = installed.data?.some((m) => m.active) ?? false;
  const streaming = job.state.status === "running";

  useEffect(() => {
    const toEnd = () => bottom.current?.scrollIntoView?.({ block: "end" });
    toEnd();
    // Web fonts change line heights after first paint; scroll again once they have loaded.
    void document.fonts?.ready.then(toEnd);
  }, [chat.data?.id, chat.data?.messages.length, job.state.text]);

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

  // A question typed on Home arrives as ?q=: send it straight away when a model is ready, otherwise leave it in the box.
  const handedOver = useRef(false);
  const handedQuestion = search.get("q");
  useEffect(() => {
    if (handedOver.current || !handedQuestion || chatId || !installed.isSuccess) return;
    handedOver.current = true;
    if (hasModel) void send(handedQuestion);
    else setInput(handedQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handedQuestion, chatId, installed.isSuccess, hasModel]);

  const remove = async (id: string) => {
    await (await api()).DELETE("/api/v1/chats/{chat_id}", { params: { path: { chat_id: id } } });
    await qc.invalidateQueries({ queryKey: ["chats"] });
    if (id === chatId) navigate("/chat");
  };

  const messages = chat.data?.messages ?? [];
  const examples = [t("example1"), t("example2"), t("example3")];
  const activeMode = chatId && chat.data?.mode ? (chat.data.mode as "free" | "qa" | "tutor") : mode;
  const modeLabel = (m: string | undefined) => t(MODES.find(([id]) => id === m)?.[1] ?? "modeFree");
  const [filter, setFilter] = useState("");
  const now = new Date();
  const groups = (["today", "week", "earlier"] as const)
    .map((key) => ({ key, items: (chats.data ?? []).filter((c) => bucket(c.created_at, now) === key && c.title.toLowerCase().includes(filter.trim().toLowerCase())) }))
    .filter((g) => g.items.length > 0);
  const lastWithSources = [...messages].reverse().find((m) => m.role === "assistant" && (m.citations?.length ?? 0) > 0);
  return (
    <div className="flex h-full">
      <aside aria-label={t("history")} className="hidden w-[272px] shrink-0 flex-col border-e border-border md:flex">
        <div className="grid gap-2.5 px-3.5 pb-2.5 pt-4">
          <Button variant="secondary" className="w-full justify-start" onClick={() => navigate("/chat")}>
            <MessageSquarePlus aria-hidden /> {t("newChat")}
            <kbd className="ms-auto rounded border border-b-2 border-border px-1.5 py-[3px] text-[11px] leading-none text-muted">Ctrl Shift N</kbd>
          </Button>
          <div className="relative">
            <Search className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-3.5 text-muted" aria-hidden />
            <input
              type="search" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t("searchChats")} placeholder={t("searchChats")}
              className="h-8 w-full rounded-lg border border-border-strong bg-surface ps-8 pe-2 text-[13px]"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {groups.map((g) => (
            <section key={g.key} aria-label={t(`group.${g.key}`)}>
              <h3 className="px-2 pb-1.5 pt-3.5 text-xs font-medium text-muted">{t(`group.${g.key}`)}</h3>
              <ul className="space-y-0.5">
                {g.items.map((c) => (
                  <li key={c.id} className="group relative">
                    <Link
                      to={`/chat/${c.id}`} aria-current={c.id === chatId ? "true" : undefined}
                      className={cn("block rounded-[5px] px-2.5 py-2 pe-8 hover:bg-surface-2", c.id === chatId && "bg-surface shadow-[inset_0_0_0_1px_var(--border)]")}
                    >
                      <span className="block truncate text-[14px] font-medium" dir="auto">{c.title}</span>
                      <span className="block text-xs text-muted">{modeLabel(c.mode)}</span>
                    </Link>
                    <button
                      type="button" aria-label={`${t("deleteChat")}: ${c.title}`}
                      className="absolute end-1.5 top-2 rounded p-1 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100"
                      onClick={() => void remove(c.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {!hasModel && installed.isSuccess && (
          <div role="alert" className="flex items-center gap-3 border-b border-brass-rule bg-brass-wash px-5 py-2 text-sm">
            {t("noModel")} <Link to="/models" className="font-medium text-brass-ink underline">{t("chooseModel")}</Link>
          </div>
        )}
        {chatId && chat.data && (
          <header className="border-b border-border px-8 py-3.5">
            <h1 className="title-serif text-[1.36rem] leading-tight" dir="auto">{chat.data.title}</h1>
            <p className="text-[13px] text-muted">{modeLabel(chat.data.mode)}</p>
          </header>
        )}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-[720px] space-y-7" aria-live="polite">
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
            {streaming && <Bubble role="assistant" text={job.state.text} activity={job.state.message || t("thinking")} onStop={() => void job.cancel()} />}
            {job.state.status === "error" && <Card role="alert" className="border-danger bg-danger-wash text-danger">{t("failed", { error: job.state.error })}</Card>}
            <div ref={bottom} />
          </div>
        </div>
        <form className="px-6 pb-4 pt-2" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
          <div className="mx-auto max-w-[760px] rounded-2xl border border-border-strong bg-surface p-1.5 shadow-raised focus-within:border-brass focus-within:shadow-[0_0_0_4px_var(--brass-wash)]">
            <textarea
              aria-label={t("messageLabel")} placeholder={t("placeholder")} rows={2} value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              className="sd-bare block min-h-12 w-full resize-none border-0 bg-transparent px-3 pb-1 pt-2.5 text-[16px] shadow-none focus:shadow-none"
            />
            <div className="flex flex-wrap items-center gap-2 px-1.5 pb-0.5 pt-1">
              <div role="radiogroup" aria-label={t("title")} className="inline-flex gap-0.5 rounded-lg border border-border bg-surface-2 p-[3px]">
                {MODES.map(([m, key, Icon]) => (
                  <button
                    key={m} type="button" role="radio" aria-checked={activeMode === m} disabled={!!chatId} onClick={() => setMode(m)}
                    className={cn("inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors disabled:cursor-default [&_svg]:size-3.5", activeMode === m ? "bg-surface font-medium text-text shadow-raised" : "text-muted enabled:hover:text-text")}
                  >
                    <Icon aria-hidden />{t(key)}
                  </button>
                ))}
              </div>
              {!chatId && mode !== "free" && (
                <label className="flex items-center gap-1.5 text-[13px] text-muted">
                  <span>{t("scope")}</span>
                  <Select
                    size="sm" value={scopeKey} onChange={setScopeKey} className="h-[30px] max-w-[220px] bg-bg text-text-2"
                    options={[
                      { value: "all", label: t("scopeAll") },
                      ...(hasPacks ? [{ value: "packs", label: t("scopePacks") }] : []),
                      ...(collections.data ?? []).map((c) => ({ value: `col:${c.id}`, label: t("scopeCollection", { name: c.name }) })),
                      ...(libraryDocs.data ?? []).filter((d) => d.status === "ready").map((d) => ({ value: `doc:${d.id}`, label: t("scopeDoc", { name: d.title }) })),
                    ]}
                  />
                </label>
              )}
              {!chatId && mode !== "free" && hasPacks && scopeKey !== "packs" && (
                <label className="flex items-center gap-1.5 text-[13px] text-muted"><input type="checkbox" checked={withPacks} onChange={(e) => setWithPacks(e.target.checked)} />{t("alsoPacks")}</label>
              )}
              {!chatId && mode !== "free" && libraryDocs.isSuccess && libraryDocs.data.length === 0 && <span className="text-[13px] text-muted">{t("noDocsYet")}</span>}
              <div className="ms-auto">
                <Button type="submit" size="icon" aria-label={t("send")} disabled={!input.trim() || !hasModel || streaming}><ArrowUp aria-hidden /></Button>
              </div>
            </div>
          </div>
          <p className="mx-auto mt-2 max-w-[760px] text-center text-xs text-muted">{t("honesty")}</p>
        </form>
      </section>

      {lastWithSources && <SourcesPanel citations={lastWithSources.citations ?? []} />}
    </div>
  );
}

/** The cited passages of the latest answer, shown in the layout's right-hand panel. */
function SourcesPanel({ citations }: { citations: Citation[] }) {
  const { t } = useTranslation("chat");
  return (
    <RightPanel>
      <section aria-label={t("passages")}>
        <div className="flex h-[52px] items-center gap-2 border-b border-border px-[18px]">
          <h2 className="text-[15px] font-semibold">{t("sources")}</h2>
          <Badge>{citations.length}</Badge>
        </div>
        <div className="p-[18px]">
          <p className="mb-4 text-[13px] text-muted">{t("passagesHelp")}</p>
          <ul>
            {citations.map((c) => (
              <li key={c.n} className="border-t border-border py-3.5 first:border-t-0 first:pt-0">
                <div className="mb-2 text-[14px] font-medium leading-snug" dir="auto">{c.title}</div>
                <div className="mb-2 text-[13px] text-muted">{c.label}</div>
                {c.quote && <blockquote className="read border-s-2 border-brass ps-3 text-[1rem] leading-[1.55] text-text-2" dir="auto">“{c.quote}”</blockquote>}
                <Link to={citationLink(c)} className="mt-2.5 inline-flex h-7 items-center gap-1.5 rounded-[5px] border border-border-strong bg-surface px-2.5 text-[13px] font-medium hover:bg-surface-2">
                  <BookOpenText className="size-3.5" aria-hidden />{t("openAt", { label: c.label || String(c.n) })}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </RightPanel>
  );
}

function Bubble({ role, text, citations, activity, onStop }: { role: string; text: string; citations?: Citation[]; activity?: string; onStop?: () => void }) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  const mine = role === "user";
  const cites = citations ?? [];
  const byN = new Map(cites.map((c) => [c.n, c]));
  const segments = cites.length ? splitCitations(text, new Set(byN.keys())) : null;
  if (mine) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[78%] whitespace-pre-wrap rounded-2xl rounded-ee-[4px] bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed" dir="auto">
          <span className="sr-only">{t("you")}: </span>{text}
        </div>
      </div>
    );
  }
  const docs = new Set(cites.map((c) => c.docId)).size;
  const copy = () => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }); };
  return (
    <div className="grid gap-2.5">
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <span className="grid size-[22px] place-items-center rounded-md bg-binding text-brass" aria-hidden><BookMark /></span>
        {activity ? (
          <span className="inline-flex items-center gap-2.5 text-text-2">
            <span className="size-3.5 animate-[sd-spin_0.9s_linear_infinite] rounded-full border-2 border-brass-rule border-t-brass" aria-hidden />
            {activity}
          </span>
        ) : (
          <span>{docs > 0 ? t("fromDocs", { count: docs }) : t("assistant")}</span>
        )}
      </div>
      <div className="read min-w-0 whitespace-pre-wrap text-[1.18rem]" dir="auto">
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
      <div className="-ms-2 flex gap-0.5">
        {onStop ? (
          <Button variant="ghost" size="sm" className="text-muted" onClick={onStop}><Square aria-hidden />{t("stop")}</Button>
        ) : (
          <Button variant="ghost" size="sm" className="text-muted" onClick={copy}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}{copied ? t("copied") : t("copy")}</Button>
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
