import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import { isolate } from "@/lib/bidi";
import { useCollections, useDocs } from "../library/hooks";

/** What a chat may read, as the API keeps it. */
export interface Scope { doc_id?: string; collection_id?: string; pack_ids?: string[]; library?: boolean }
/** The same as a choice: "all", "packs", "col:<id>" or "doc:<id>", and whether the knowledge packs come on top of it. */
export interface Reads { from: string; packs: boolean }

export function toScope({ from, packs }: Reads): Scope {
  if (from === "packs") return { pack_ids: ["*"], library: false };
  const base: Scope = from.startsWith("doc:") ? { doc_id: from.slice(4) } : from.startsWith("col:") ? { collection_id: from.slice(4) } : {};
  return packs ? { ...base, pack_ids: ["*"] } : base;
}
export function toReads(s: Scope = {}): Reads {
  if (s.library === false) return { from: "packs", packs: false };
  return { from: s.doc_id ? `doc:${s.doc_id}` : s.collection_id ? `col:${s.collection_id}` : "all", packs: !!s.pack_ids?.length };
}

/** The names of what a chat reads, the choices there are, and whether there is anything to read yet. */
export function useReads({ from, packs }: Reads) {
  const { t } = useTranslation("chat");
  const docs = useDocs(null), collections = useCollections();
  const installed = useQuery({ queryKey: ["packs-installed"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/installed")) as unknown as { id: string; broken: boolean }[] });
  const hasPacks = (installed.data ?? []).some((p) => !p.broken);
  const doc = docs.data?.find((d) => from === `doc:${d.id}`), ready = (docs.data ?? []).filter((d) => d.status === "ready");
  const collection = collections.data?.find((c) => from === `col:${c.id}`);
  const loaded = from.startsWith("doc:") ? docs.isSuccess : from.startsWith("col:") ? collections.isSuccess : true;
  const name = from === "all" ? t("scopeAll") : from === "packs" ? t("scopePacks") : doc?.title ?? collection?.name ?? (loaded ? t("scopeGone") : "…");
  // Nothing in here can be read yet: there are no documents, or they are still being prepared.
  const none = docs.isSuccess && !packs && (from === "all" ? ready.length === 0 : !!doc && doc.status !== "ready");
  const waiting = (doc ? [doc] : docs.data ?? []).some((d) => d.status !== "ready" && d.status !== "error");
  return {
    name: packs ? t("scopeWithPacks", { scope: isolate(name) }) : name,
    empty: none && (waiting ? ("waiting" as const) : ("empty" as const)),
    hasPacks, collections: collections.data ?? [],
    // the one it was opened with stays in the list while it is being prepared
    docs: doc && !ready.includes(doc) ? [doc, ...ready] : ready,
  };
}
