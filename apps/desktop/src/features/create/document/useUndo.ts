import type { Editor } from "@tiptap/core";
import { useLayoutEffect, useRef, useState } from "react";
import type { Document } from "@/lib/document";
import type { DocumentSession } from "../useDocumentSession";

const state = (d: Document | null) => (d ? JSON.stringify([d.title, d.subtitle, d.authors, d.themeId, d.settings, d.sections]) : "");

/** Undo and redo on the page: first what was typed since the text was last replaced, step by step, then the saved
 *  versions. `walking` is true while several versions are passed in one go, so the page can wait for the last one. */
export function useUndo(session: DocumentSession, editor: Editor | null): { walking: boolean; run: (kind: "undo" | "redo") => Promise<void> } {
  const { localRef, resetKey, server } = session;
  const start = useRef({ state: "", version: 0 });
  useLayoutEffect(() => { start.current = { state: state(localRef.current), version: localRef.current?.version ?? 0 }; }, [resetKey, localRef]);
  const [walking, setWalking] = useState(false);
  const run = async (kind: "undo" | "redo") => {
    if (editor && !editor.isDestroyed && editor.can()[kind]()) { editor.commands[kind](); return; }
    const from = start.current;
    // What was typed here was saved, and then taken back here. Those versions are behind us: go back past them first.
    if (kind === "undo" && server && server.version !== from.version && state(localRef.current) === from.state) {
      setWalking(true);
      try {
        for (let i = 0; i < 30; i++) {
          if (!(await session.history("undo"))) return;
          if (state(localRef.current) === from.state) break;
        }
        await session.history("undo");
      } finally { setWalking(false); }
    } else await session.history(kind);
  };
  return { walking, run };
}
