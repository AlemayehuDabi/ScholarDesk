import { useQueryClient } from "@tanstack/react-query";
import { Library, MessagesSquare, MoreHorizontal, TextQuote, Trash2, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { create } from "zustand";
import { ToolMenu } from "@/components/Menu";
import { Empty, Failed, Page, PageBar, SidePanel, useConfirm } from "@/components/page";
import { Notice, ToolButton } from "@/components/tools";
import { Button } from "@/components/ui";
import { useModel } from "@/features/models/ChooseModel";
import { useEngine } from "@/features/models/hooks";
import { api, unwrap } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useWidth } from "@/lib/width";
import { isolate } from "@/lib/bidi";
import { NARROW } from "@/stores/ui";
import { AllChats } from "./AllChats";
import { Composer, toMessage, useBoxModel } from "./Composer";
import { column, Conversation, exchangesOf, Opening } from "./Conversation";
import { useChat, useChats, type Chat } from "./hooks";
import { kindOf, type Kind } from "./kinds";
import { KindMenu, ReadsMenu } from "./menus";
import { Kinds, NewChat } from "./NewChat";
import { toReads, toScope, useReads, type Reads } from "./scope";
import { Passages } from "./sources";
import { forget, isBusy, reason, send, stop, useTurns } from "./turns";

type Panel = "chats" | "sources";
/** The panel beside the conversation stays as it was chosen while the app is open. */
const usePanel = create<{ open: Panel | null }>()(() => ({ open: null }));

/** What a new chat will be. The address can say it: ?mode=qa|tutor, and ?doc= or ?collection= for what it reads. */
interface Setup { kind: Kind; reads: Reads }
const setupOf = (address: URLSearchParams): Setup => ({
  kind: kindOf(address.get("mode")).id,
  reads: { from: address.get("doc") ? `doc:${address.get("doc")}` : address.get("collection") ? `col:${address.get("collection")}` : "all", packs: false },
});

export function ChatPage() {
  const { t } = useTranslation(["chat", "common", "classroom"]);
  const { chatId } = useParams(), [address] = useSearchParams(), navigate = useNavigate(), qc = useQueryClient();
  const model = useBoxModel(useModel()), engine = useEngine(), chats = useChats(), chat = useChat(chatId);
  const roomy = useWidth() >= NARROW, open = usePanel((s) => s.open);
  const [setup, setSetup] = useState(() => setupOf(address));
  const [text, setText] = useState("");
  const [starting, setStarting] = useState(false);
  const [trouble, setTrouble] = useState<{ sending: boolean; text: string } | null>(null);
  const [about, setAbout] = useState(-1); // the answer the reader is at
  const [ask, asking] = useConfirm();
  const box = useRef<HTMLDivElement>(null);

  // A link to a new chat of some kind also counts while this page is open already.
  const asked = chatId ? "" : address.toString(), [seen, setSeen] = useState(asked);
  if (asked !== seen) { setSeen(asked); if (["mode", "doc", "collection"].some((k) => address.has(k))) setSetup(setupOf(address)); }

  const state = useTurns((s) => (chatId ? s[chatId]?.state : undefined)), question = useTurns((s) => (chatId ? s[chatId]?.text : undefined));
  const messages = chat.data?.messages ?? [], going = messages.length > 0 || (!!state && state !== "unsent");
  const kind = kindOf(chatId ? chat.data?.mode : setup.kind), reads = chatId ? toReads(chat.data?.scope) : setup.reads, of = useReads(reads);
  const busy = starting || isBusy(state), canAsk = !busy && !model.none && !model.loading && (!chatId || chat.isSuccess), gone = chat.data === null;
  const name = (messages.length ? chat.data?.title : question?.trim().split("\n")[0]) ?? (chat.isPending ? chats.data?.find((c) => c.id === chatId)?.title : undefined);
  const title = (chatId && !gone && name) || t(chatId && !chat.data ? "title" : "newChat");
  const why = (e: unknown) => isolate(reason(e) ?? t("common:status.backendDown"));
  // A message that did not get through goes back to the box, before anything written since.
  const giveBack = (message: string) => setText((now) => (now.trim() ? `${message}\n\n${now}` : message));

  const submit = async (message: string, from?: "address") => {
    const body = message.trim();
    if (!body || !canAsk) return;
    setTrouble(null);
    if (message === text) setText(""); // an example, or a question asked again, leaves the box alone
    if (chatId) return void send(qc, chatId, body);
    setStarting(true);
    try {
      const made = unwrap(await (await api()).POST("/api/v1/chats", { body: { mode: setup.kind, scope: { ...toScope(setup.reads) }, title: null, project_id: null } })) as unknown as Chat;
      qc.setQueryData<Chat>(["chat", made.id], { mode: setup.kind, scope: toScope(setup.reads), ...made, messages: [] });
      void send(qc, made.id, body);
      navigate(`/chat/${made.id}`, { replace: from === "address" }); // from Home: Back leads Home again
    } catch (e) {
      giveBack(message);
      setTrouble({ sending: true, text: t("notSent", { error: why(e) }) });
    } finally { setStarting(false); }
  };

  // without a model an example waits in the box: it takes the place of an earlier one, never of what was written
  const tried = useRef("");
  const example = (words: string) => {
    toMessage();
    if (canAsk) return void submit(words);
    const before = tried.current;
    tried.current = words;
    setText((now) => (!now.trim() || now === before ? words : `${now}\n\n${words}`));
  };
  const again = useRef(submit);
  again.current = submit;
  const onAgain = useCallback((message: string) => { toMessage(); void again.current(message); }, []);
  // A question typed on Home arrives as ?q=: it is sent straight away when a model is ready, otherwise it waits in the box.
  const handed = useRef(false), q = address.get("q");
  useEffect(() => {
    if (!q || chatId || handed.current || !engine.isFetched) return;
    handed.current = true;
    const rest = new URLSearchParams(address);
    rest.delete("q"); // coming back to this address must not ask it a second time
    navigate({ pathname: "/chat", search: rest.toString() }, { replace: true });
    if (canAsk) void again.current(q, "address"); else setText(q);
  }, [q, chatId, engine.isFetched, canAsk, address, navigate]);
  useEffect(() => setTrouble(null), [chatId]);
  useEffect(() => {
    const turn = chatId && useTurns.getState()[chatId];
    if (!turn || turn.state !== "unsent") return;
    forget(chatId);
    giveBack(turn.text);
    setTrouble({ sending: true, text: t("notSent", { error: isolate(turn.error ?? t("common:status.backendDown")) }) });
  }, [chatId, state, t]);

  const remove = async (c: { id: string; title: string }) => {
    if (!(await ask({ title: t("deleteAsk", { title: isolate(c.title) }), body: t("deleteBody"), action: t("deleteChat"), danger: true }))) return;
    setTrouble(null);
    try {
      await stop(c.id);
      unwrap(await (await api()).DELETE("/api/v1/chats/{chat_id}", { params: { path: { chat_id: c.id } } }));
    } catch (e) {
      setTrouble({ sending: false, text: t("deleteFailed", { error: why(e) }) });
      if (c.id === chatId) toMessage(); // the tip of "More" would lie on the notice
      return;
    }
    if (c.id === chatId) navigate("/chat", { replace: true }); else document.querySelector<HTMLElement>("#chat-panel input")?.focus();
    forget(c.id);
    qc.removeQueries({ queryKey: ["chat", c.id] });
    await qc.invalidateQueries({ queryKey: ["chats"] });
  };

  const grounded = kind.id !== "free", cited = !!chatId && going && (grounded || messages.some((m) => m.citations?.length));
  const panel = open === "sources" && !cited ? null : open;
  const show = (to: Panel | null) => { // on to its search, or its first passage: with the keyboard it is a long way there
    usePanel.setState({ open: to });
    if (to) requestAnimationFrame(() => document.querySelector<HTMLElement>("#chat-panel :is(input, li a)")?.focus());
  };
  const close = () => { document.getElementById(`chat-${panel}`)?.focus(); show(null); };
  const opener = (which: Panel, icon: LucideIcon, label: string) =>
    <ToolButton id={`chat-${which}`} icon={icon} label={label} showLabel={roomy} pressed={panel === which} aria-expanded={panel === which} onClick={() => show(panel === which ? null : which)} />;

  const active = model.installed.find((m) => m.active)?.name ?? (engine.data?.model_id?.startsWith("remote:") ? t("classroom:title") : null);
  const composer = (large: boolean) => (
    <Composer
      large={large} value={text} onChange={setText} hint={t(going ? "followUp" : kind.hint)} trouble={trouble?.sending ? trouble.text : null}
      onSend={() => void submit(text)} onStop={() => chatId && void stop(chatId)} ready={canAsk} busy={busy} stopping={starting || state === "stopping"} model={model} active={active}
      onPage={going ? (by) => box.current?.scrollBy({ top: by * box.current.clientHeight * 0.85 }) : undefined}
      start={chatId ? chat.data && <>
        <KindMenu kind={kind} onPick={(k) => { setSetup({ kind: k, reads }); navigate("/chat"); }} />
        {grounded && <span title={of.name} className="@container inline-flex h-tool min-w-7 flex-1 items-center gap-1.5 px-1.5 text-[0.8125rem] text-muted"><Library aria-hidden className="size-4 shrink-0" /><span className="sr-only">{t("scopeMenu", { scope: of.name })}</span><span aria-hidden className="truncate @max-[4.75rem]:hidden"><bdi>{of.name}</bdi></span></span>}
      </> : grounded && <ReadsMenu value={reads} of={of} onChange={(to) => setSetup({ ...setup, reads: to })} />}
    >{!chatId && <Kinds value={setup.kind} onChange={(k) => setSetup({ ...setup, kind: k })} />}</Composer>
  );

  return (
    <Page
      flush
      bar={
        <PageBar title={title}>
          {opener("chats", MessagesSquare, t("allChats"))}
          {cited && opener("sources", TextQuote, t("sources"))}
          {chatId && chat.data && <ToolMenu icon={MoreHorizontal} label={t("common:actions.more")} align="end" items={[{ key: "delete", icon: Trash2, label: t("deleteChat"), danger: true, onSelect: () => void remove({ id: chatId, title }) }]} />}
        </PageBar>
      }
      panel={panel && (
        <div id="chat-panel" className="contents" onKeyDown={(e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) close(); }}>
          {panel === "chats" ? <AllChats current={chatId} onDelete={(c) => void remove(c)} onClose={close} /> : <Sources chat={chat.data} about={about} onClose={close} />}
        </div>
      )}
    >
      {trouble && !trouble.sending && <Notice tone="danger" action={<ToolButton icon={X} label={t("common:actions.close")} onClick={() => { setTrouble(null); toMessage(); }} />}>{trouble.text}</Notice>}
      {gone ? <Empty className="my-auto" title={t("gone")} body={t("goneBody")} action={<Button onClick={() => navigate("/chat")}>{t("newChat")}</Button>} />
        : chatId && chat.isError && !chat.data ? <div className={cn(column, "pt-8")}><Failed onRetry={() => void chat.refetch()} /></div>
        : !chatId || (chat.data && !going) ? <NewChat kind={kind} empty={kind.id === "qa" && of.empty} canAsk={!busy} onExample={example}>{composer(true)}</NewChat>
        : <>
            {chat.data ? <Conversation key={chatId} id={chatId} title={title} messages={messages} grounded={grounded} canAsk={canAsk} box={box} onAgain={onAgain} onAbout={setAbout} /> : <Opening />}
            <div className={cn(column, "shrink-0 pb-3")}>
              <div className="-mx-3">{composer(false)}</div>
              <p className="mt-2 text-balance text-center text-[0.78125rem] leading-[1.125rem] text-muted">{t("honesty")}</p>
            </div>
          </>}
      {asking}
    </Page>
  );
}

/** The passages behind the answer the reader is at. */
function Sources({ chat, about, onClose }: { chat: Chat | null | undefined; about: number; onClose: () => void }) {
  const { t } = useTranslation("chat");
  const x = exchangesOf(chat?.messages ?? [])[about];
  return <SidePanel title={t("sources")} onClose={onClose}>{x?.cites.length ? <Passages question={x.question ?? ""} cites={x.cites} /> : <p className="px-4 pt-1 text-[0.84375rem] leading-5 text-muted">{t("noSources")}</p>}</SidePanel>;
}
