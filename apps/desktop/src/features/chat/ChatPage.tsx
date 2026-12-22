import { Banner } from "@astryxdesign/core/Banner";
import { Blockquote } from "@astryxdesign/core/Blockquote";
import { Button } from "@astryxdesign/core/Button";
import {
  ChatComposer, ChatComposerInput, ChatLayout, ChatMessage, ChatMessageBubble, ChatMessageList,
} from "@astryxdesign/core/Chat";
import { Drawer } from "@astryxdesign/core/Drawer";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuDivider, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenText, Check, Copy, Cpu, History, Lightbulb, MessageCircle, Paperclip, Search, Trash2, type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RightPanel } from "@/components/RightPanel";
import { api, unwrap } from "@/lib/api";
import { citationLink, splitCitations, type Citation } from "@/lib/citations";
import { useJob } from "@/lib/jobs";
import { useCollections, useDocs } from "../library/hooks";
import { useInstalled } from "../models/hooks";
import { useChats, type ChatSummary } from "./hooks";
import "./chat.css";

interface Message { id: string; role: string; content: string; citations?: Citation[] }
interface ChatData { id: string; title: string; mode?: string; messages: Message[] }
type Mode = "free" | "qa" | "tutor";

/** The three ways to chat: [mode, label key, tag key, description key, icon, example keys]. */
const MODES = [
  ["free", "modeFree", "modeFreeTag", "modeFreeDesc", MessageCircle, ["example1", "example2", "example3"]],
  ["qa", "modeDocs", "modeDocsTag", "modeDocsDesc", BookOpenText, ["qaExample1", "qaExample2", "qaExample3"]],
  ["tutor", "modeTutor", "modeTutorTag", "modeTutorDesc", Lightbulb, ["tutorExample1", "tutorExample2", "tutorExample3"]],
] as const satisfies readonly (readonly [Mode, string, string, string, LucideIcon, readonly string[]])[];
const modeInfo = (m: string | undefined) => MODES.find(([id]) => id === m) ?? MODES[0];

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
  const [mode, setMode] = useState<Mode>(search.get("mode") === "qa" ? "qa" : search.get("mode") === "tutor" ? "tutor" : "free");
  const [scopeKey, setScopeKey] = useState<string>(search.get("doc") ? `doc:${search.get("doc")}` : search.get("collection") ? `col:${search.get("collection")}` : "all");
  const collections = useCollections();
  const libraryDocs = useDocs(null);
  const packs = useQuery({ queryKey: ["packs-installed"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/installed")) as unknown as { id: string; broken: boolean }[] });
  const hasPacks = (packs.data ?? []).some((p) => !p.broken);
  const [withPacks, setWithPacks] = useState(false);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null); // the user's message while the reply streams
  const [historyOpen, setHistoryOpen] = useState(false);

  const chats = useChats();
  const chat = useQuery({
    queryKey: ["chat", chatId], enabled: !!chatId,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats/{chat_id}", { params: { path: { chat_id: chatId! } } })) as unknown as ChatData,
  });
  const activeModel = installed.data?.find((m) => m.active);
  const hasModel = !!activeModel;
  const streaming = job.state.status === "running";
  const activeMode: Mode = chatId && chat.data?.mode ? (chat.data.mode as Mode) : mode;

  const scopes = useMemo(() => [
    { value: "all", label: t("scopeAll") },
    ...(hasPacks ? [{ value: "packs", label: t("scopePacks") }] : []),
    ...(collections.data ?? []).map((c) => ({ value: `col:${c.id}`, label: t("scopeCollection", { name: c.name }) })),
    ...(libraryDocs.data ?? []).filter((d) => d.status === "ready").map((d) => ({ value: `doc:${d.id}`, label: t("scopeDoc", { name: d.title }) })),
  ], [t, hasPacks, collections.data, libraryDocs.data]);
  const scopeLabel = scopes.find((s) => s.value === scopeKey)?.label ?? t("scopeAll");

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
    if (!body || streaming || !hasModel) return;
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
  const [handedOver, setHandedOver] = useState(false);
  const handedQuestion = search.get("q");
  useEffect(() => {
    if (handedOver || !handedQuestion || chatId || !installed.isSuccess) return;
    setHandedOver(true);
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
  const lastWithSources = [...messages].reverse().find((m) => m.role === "assistant" && (m.citations?.length ?? 0) > 0);
  const conversation = messages.length > 0 || !!pending;
  const [, , , , ModeIcon] = modeInfo(activeMode);

  const footnote = !chatId && activeMode !== "free" && libraryDocs.isSuccess && libraryDocs.data.length === 0 ? t("noDocsYet") : conversation ? t("honesty") : null;
  const composer = (
    <VStack gap={2}>
      <ChatComposer
        value={input} onChange={setInput} onSubmit={(v) => void send(v)}
        isStopShown={streaming} onStop={() => void job.cancel()} isDisabled={!hasModel}
        status={job.state.status === "error" ? { type: "error", message: t("failed", { error: job.state.error }) } : undefined}
        statusPosition="top"
        placeholder={conversation ? t("followUp") : t("placeholder")}
        input={<ChatComposerInput label={t("messageLabel")} className={conversation ? "sd-bare" : "sd-bare min-h-14"} />}
        footerActions={
          <>
            <DropdownMenu
              button={{ label: t(modeInfo(activeMode)[1]), variant: "ghost", size: "sm", icon: <Icon icon={ModeIcon} size="sm" />, isDisabled: !!chatId, children: t(modeInfo(activeMode)[1]) }}
              menuWidth={300}
            >
              <DropdownMenuRadioGroup label={t("chatMode")} value={activeMode} onChange={(v) => setMode(v as Mode)}>
                {MODES.map(([m, label, , desc, MIcon]) => <DropdownMenuRadioItem key={m} value={m} label={t(label)} description={t(desc)} icon={MIcon} />)}
              </DropdownMenuRadioGroup>
            </DropdownMenu>
            {!chatId && activeMode !== "free" && (
              <DropdownMenu
                button={{ label: t("scopeMenu", { scope: scopeLabel }), variant: "ghost", size: "sm", icon: <Icon icon={Paperclip} size="sm" />, tooltip: scopeLabel, children: <Text type="inherit" maxLines={1} className="max-w-48">{scopeLabel}</Text> }}
                menuWidth={320} menuMaxHeight={360}
              >
                <DropdownMenuRadioGroup label={t("scope")} value={scopeKey} onChange={setScopeKey}>
                  {scopes.map((s) => (
                    // Long document titles stay on one line; the full title stays the row's accessible name.
                    <DropdownMenuRadioItem key={s.value} value={s.value} label={<Text type="inherit" maxLines={1} className="max-w-80">{s.label}</Text>} aria-label={s.label} />
                  ))}
                </DropdownMenuRadioGroup>
                {hasPacks && scopeKey !== "packs" && (
                  <>
                    <DropdownMenuDivider />
                    <DropdownMenuCheckboxItem label={t("alsoPacks")} value={withPacks} onChange={setWithPacks} />
                  </>
                )}
              </DropdownMenu>
            )}
            {activeModel && <Button label={t("modelChip", { name: activeModel.name })} variant="ghost" size="sm" href="/models" icon={<Icon icon={Cpu} size="sm" />}>{activeModel.name}</Button>}
          </>
        }
      />
      {footnote && <Text type="supporting" color="secondary" justify="center">{footnote}</Text>}
    </VStack>
  );

  const starters = (
    <HStack gap={2} wrap="wrap" hAlign="center">
      {modeInfo(activeMode)[5].map((key) => (
        <Button key={key} label={t(key)} variant="secondary" size="sm" icon={<Icon icon={ModeIcon} size="sm" />} isDisabled={!hasModel} onClick={() => void send(t(key))} />
      ))}
    </HStack>
  );

  return (
    <VStack height="100%">
      <VStack height="100%" className="min-h-0 overflow-hidden">
        <Toolbar
          label={t("title")}
          startContent={
            <HStack gap={3} vAlign="center">
              <Button label={t("allChats")} variant="ghost" icon={<Icon icon={History} size="sm" />} isIconOnly onClick={() => setHistoryOpen(true)} />
              {chatId && chat.data && (
                <Text type="label" weight="medium" maxLines={1} as="h1">{chat.data.title}</Text>
              )}
            </HStack>
          }
          endContent={
            <HStack gap={1} vAlign="center">
              {chatId && (
                <MoreMenu label={t("moreActions")} items={[{ label: t("deleteChat"), icon: Trash2, onClick: () => void remove(chatId) }]} />
              )}
            </HStack>
          }
        />
        {!hasModel && installed.isSuccess && (
          <VStack paddingInline={4} role="alert">
            <Banner status="warning" title={t("noModel")} collapsible={false} endContent={<Button label={t("chooseModel")} variant="secondary" size="sm" href="/models" />} />
          </VStack>
        )}
        <StackItem size="fill" className="flex min-h-0 flex-col overflow-hidden">
          {conversation ? (
            <ChatLayout density="spacious" composer={composer}>
              <ChatMessageList isStreaming={streaming} density="spacious">
                {messages.map((m) => <Turn key={m.id} role={m.role} text={m.content} citations={m.citations} />)}
                {pending && <Turn role="user" text={pending} />}
                {streaming && <Turn role="assistant" text={job.state.text} activity={job.state.message || t("thinking")} />}
              </ChatMessageList>
            </ChatLayout>
          ) : (
            <VStack height="100%" vAlign="center" hAlign="center" paddingInline={6} paddingBlockEnd={10} className="overflow-y-auto">
              <VStack gap={6} width="100%" maxWidth={720}>
                <Heading level={1} type="display-3" justify="center" textWrap="balance">{t("heroTitle")}</Heading>
                {composer}
                {starters}
              </VStack>
            </VStack>
          )}
        </StackItem>
      </VStack>

      <HistoryDrawer isOpen={historyOpen} onOpenChange={setHistoryOpen} chats={chats.data ?? []} currentId={chatId} onDelete={(id) => void remove(id)} />
      {lastWithSources && <SourcesPanel citations={lastWithSources.citations ?? []} />}
    </VStack>
  );
}

/** Every conversation, searchable and grouped by age, in a drawer from the start edge. */
function HistoryDrawer({ isOpen, onOpenChange, chats, currentId, onDelete }: {
  isOpen: boolean; onOpenChange: (v: boolean) => void; chats: ChatSummary[]; currentId?: string; onDelete: (id: string) => void;
}) {
  const { t } = useTranslation("chat");
  const navigate = useNavigate();
  const [filter, setFilter] = useState("");
  const now = new Date();
  const groups = (["today", "week", "earlier"] as const)
    .map((key) => ({ key, items: chats.filter((c) => bucket(c.created_at, now) === key && c.title.toLowerCase().includes(filter.trim().toLowerCase())) }))
    .filter((g) => g.items.length > 0);
  return (
    <Drawer isOpen={isOpen} onOpenChange={onOpenChange} label={t("history")} side="start" width={360} padding={4}>
      <VStack gap={4}>
        <Heading level={2}>{t("allChats")}</Heading>
        <TextInput type="search" label={t("searchChats")} isLabelHidden placeholder={t("searchChats")} value={filter} onChange={setFilter} startIcon={Search} />
        {groups.length === 0 && <Text color="secondary">{t("noChats")}</Text>}
        {groups.map((g) => (
          <List key={g.key} header={<Text type="label" color="secondary">{t(`group.${g.key}`)}</Text>} edge="outset">
            {g.items.map((c) => (
              <ListItem
                key={c.id} label={c.title} description={t(modeInfo(c.mode)[1])} isSelected={c.id === currentId}
                onClick={() => { onOpenChange(false); navigate(`/chat/${c.id}`); }}
                endContent={<Button label={`${t("deleteChat")}: ${c.title}`} variant="ghost" size="sm" icon={<Icon icon={Trash2} size="sm" />} isIconOnly onClick={(e) => { e.stopPropagation(); onDelete(c.id); }} />}
              />
            ))}
          </List>
        ))}
      </VStack>
    </Drawer>
  );
}

/** The cited passages of the latest answer, shown in the layout's right-hand panel. */
function SourcesPanel({ citations }: { citations: Citation[] }) {
  const { t } = useTranslation("chat");
  return (
    <RightPanel>
      <VStack as="section" aria-label={t("passages")} gap={4} padding={4}>
        <VStack gap={1}>
          <Heading level={2}>{t("sources")}</Heading>
          <Text type="supporting" color="secondary">{t("passagesHelp")}</Text>
        </VStack>
        <List hasDividers edge="flush">
          {citations.map((c) => (
            <ListItem
              key={c.n} align="start"
              startContent={<Text type="label" weight="semibold" color="accent">{c.n}</Text>}
              label={<Text type="label" weight="semibold">{c.title}</Text>}
              description={
                <VStack gap={2}>
                  <Text type="supporting" color="secondary">{c.label}</Text>
                  {c.quote && <Blockquote><Text type="inherit" dir="auto">“{c.quote}”</Text></Blockquote>}
                  <HStack>
                    <Button label={t("openAt", { label: c.label || String(c.n) })} variant="secondary" size="sm" href={citationLink(c)} icon={<Icon icon={BookOpenText} size="sm" />} />
                  </HStack>
                </VStack>
              }
            />
          ))}
        </List>
      </VStack>
    </RightPanel>
  );
}

/** One turn of the conversation: the user's message in a bubble, or the assistant's answer in the reading face with
 *  its [n] markers turned into links that open the source at the cited page. */
function Turn({ role, text, citations, activity }: { role: string; text: string; citations?: Citation[]; activity?: string }) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  if (role === "user") {
    return (
      <ChatMessage sender="user">
        <ChatMessageBubble><Text type="inherit" dir="auto">{text}</Text></ChatMessageBubble>
      </ChatMessage>
    );
  }
  const cites = citations ?? [];
  const byN = new Map(cites.map((c) => [c.n, c]));
  const segments = cites.length ? splitCitations(text, new Set(byN.keys())) : null;
  const docs = new Set(cites.map((c) => c.docId)).size;
  const copy = () => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }); };
  return (
    <ChatMessage sender="assistant">
      <ChatMessageBubble variant="ghost">
        <VStack gap={3}>
          {activity && (
            <HStack gap={2} vAlign="center"><Spinner size="sm" aria-label={activity} /><Text type="supporting" color="secondary">{activity}</Text></HStack>
          )}
          <Text type="inherit" as="div" className="read whitespace-pre-wrap text-[1.0625rem] leading-relaxed" dir="auto">
            {segments
              ? segments.map((seg, i) => seg.kind === "text" ? <Text key={i} type="inherit">{seg.text}</Text> : <CitationLink key={i} c={byN.get(seg.n)!} compact />)
              : text}
          </Text>
          {cites.length > 0 && (
            <HStack gap={1.5} wrap="wrap" vAlign="center" aria-label={t("sources")}>
              {cites.map((c) => <CitationLink key={c.n} c={c} />)}
            </HStack>
          )}
          {!activity && (
            <HStack gap={2} vAlign="center">
              <Button label={copied ? t("copied") : t("copy")} variant="ghost" size="sm" icon={<Icon icon={copied ? Check : Copy} size="sm" />} isIconOnly tooltip={copied ? t("copied") : t("copy")} onClick={copy} />
              {docs > 0 && <Text type="supporting" color="secondary">{t("fromDocs", { count: docs })}</Text>}
            </HStack>
          )}
        </VStack>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

/** A citation: opens the source at the exact page with the passage highlighted. Compact inside the text, with the
 *  title and page in the source row under the answer. */
function CitationLink({ c, compact }: { c: Citation; compact?: boolean }) {
  const { t } = useTranslation("chat");
  const inferred = Boolean((c as Citation & { inferred?: boolean }).inferred);
  return (
    <AxLink
      href={citationLink(c)} label={t("openSource", { label: c.label, title: c.title })} tooltip={`${c.title}${c.label ? ` · ${c.label}` : ""}`}
      className={`sd-cite inline-flex items-center rounded-md border px-1.5 font-sans text-xs font-medium no-underline ${compact ? "mx-0.5 align-[2px]" : "py-0.5"} ${inferred ? "border-dashed" : ""}`}
    >
      {compact ? c.n : `${c.n} · ${c.title}${c.label ? ` · ${c.label}` : ""}`}
    </AxLink>
  );
}
