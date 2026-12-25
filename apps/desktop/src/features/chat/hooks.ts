import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import type { Citation } from "@/lib/citations";
import type { RecentItem } from "../registry";
import type { Scope } from "./scope";

export interface ChatSummary { id: string; title: string; mode?: string; created_at?: string }
/** `inferred`: the answer names no source; this is the passage that fits it best. */
export type Cite = Citation & { inferred?: boolean };
export interface Message { id: string; role: string; content: string; citations?: Cite[] }
export interface Chat { id: string; title: string; mode?: string; scope?: Scope; messages: Message[] }

export const useChats = () =>
  useQuery({ queryKey: ["chats"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats", { params: { query: {} } })) as unknown as ChatSummary[] });

/** One conversation, or `null` when there is no such chat (any more). */
export const useChat = (id: string | undefined) =>
  useQuery({
    queryKey: ["chat", id], enabled: !!id,
    queryFn: async () => {
      const res = await (await api()).GET("/api/v1/chats/{chat_id}", { params: { path: { chat_id: id! } } });
      return res.response.status === 404 ? null : (unwrap(res) as unknown as Chat);
    },
  });

/** The latest conversations, for the sidebar. */
export function useRecentChats(): RecentItem[] {
  const chats = useChats();
  return [...(chats.data ?? [])]
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    .slice(0, 5)
    .map((c) => ({ id: c.id, title: c.title, to: `/chat/${c.id}` }));
}
