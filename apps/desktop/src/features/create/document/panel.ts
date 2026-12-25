import { create } from "zustand";
import { persist } from "zustand/middleware";

export type DocumentPanel = "refine" | "settings" | "history";

/** The side panel of the document editor. It is closed until it is asked for, and then the same in every document. */
export const useDocumentPanel = create<{ panel: DocumentPanel | null; setPanel: (panel: DocumentPanel | null) => void }>()(
  persist((set) => ({ panel: null, setPanel: (panel) => set({ panel }) }), { name: "scholardesk-document" }),
);
