import type { Block } from "@/lib/document";

export interface QuickActionInfo { key: string; label: string; needs: string[]; types: string[] }
export interface Controls { formality: number; length: number; level: "school" | "undergrad" | "graduate" | "expert" | null }
export const NO_CONTROLS: Controls = { formality: 0, length: 0, level: null };
export const controlsActive = (c: Controls): boolean => c.formality !== 0 || c.length !== 0 || c.level !== null;

export interface RefineSelection { sectionId: string; blockIds: string[]; snippet: string | null }
export interface InlinePart { op: "equal" | "insert" | "delete"; text: string }
export interface RefineChange {
  blockId: string;
  before: Block;
  after: Block[];
  inline: InlinePart[];
  droppedCitations: string[];
  snippetFallback?: boolean;
  drift?: boolean;
}
export interface Skipped { blockId: string; reason: "not_text" | "failed" | "invalid" | "unchanged"; error?: string }
export interface Proposal { baseVersion: number; selection: RefineSelection; instruction: string; changes: RefineChange[]; skipped: Skipped[] }

export interface Suggestion { id: string; sectionId: string; blockId: string; index: number | null; original: string; suggestion: string; reason: string; kind: "spelling" | "grammar" | "clarity" | "repetition" }
export interface ProofResult { baseVersion: number; suggestions: Suggestion[]; checked: number; failed: number; truncated: boolean }

export interface RefineRequest { instruction?: string; action?: string; params?: Record<string, string>; controls?: Controls }
