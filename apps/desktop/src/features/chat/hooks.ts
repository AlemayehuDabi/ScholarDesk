import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";
import type { RecentItem } from "../registry";

export interface ChatSummary { id: string; title: string; mode?: string; created_at?: string }

export const useChats = () =>
  useQuery({ queryKey: ["chats"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/chats", { params: { query: {} } })) as unknown as ChatSummary[] });

/** The latest conversations, for the sidebar. */
export function useRecentChats(): RecentItem[] {
  const chats = useChats();
  return [...(chats.data ?? [])]
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    .slice(0, 5)
    .map((c) => ({ id: c.id, title: c.title, to: `/chat/${c.id}` }));
}
