import { useMemo, useRef, useState } from "react";
import type { RefineTarget } from "@/features/refine/target";
import type { RefineRequest, RefineSelection } from "@/features/refine/types";
import type { DocumentSession } from "../useDocumentSession";

/** A change that the AI suggests: asked for, looked at on the page, then accepted (all of it, some of it, or on a branch)
 *  or discarded. */
export function useSuggestion({ refine, proof }: Pick<DocumentSession, "refine" | "proof">) {
  const asked = useRef<{ selection: RefineSelection; req: RefineRequest } | null>(null);
  const proposal = refine.running ? null : refine.proposal;
  const [side, setSide] = useState<"before" | "after">("after");
  const [left, setLeft] = useState<string[]>([]); // the changes that should stay as they were
  const [seen, setSeen] = useState(proposal);
  if (seen !== proposal) { setSeen(proposal); setSide("after"); setLeft([]); }
  const kept = useMemo(() => (proposal?.changes ?? []).filter((c) => !left.includes(c.blockId)), [proposal, left]);
  const run = (selection: RefineSelection, req: RefineRequest) => {
    asked.current = { selection, req };
    proof.discard(); refine.clearBranch();
    void refine.run(selection, req);
  };
  return {
    proposal, kept, side, setSide,
    toggle: (id: string) => setLeft((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])),
    ask: (on: RefineTarget, req: RefineRequest) => run({ sectionId: on.sectionId, blockIds: on.blockIds, snippet: on.snippet }, req),
    /** The same question once more. */
    again: () => { const a = asked.current ?? (proposal && { selection: proposal.selection, req: { instruction: proposal.instruction } }); refine.discard(); if (a) run(a.selection, a.req); },
    accept: (branch?: string) => refine.accept(kept.map((c) => c.blockId), branch),
    discard: refine.discard,
  };
}
export type Suggested = ReturnType<typeof useSuggestion>;
