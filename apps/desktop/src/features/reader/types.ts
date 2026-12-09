export interface Chunk {
  id: string;
  ordinal: number;
  text: string;
  page: number | null;
  pageEnd: number | null;
  slide: number | null;
  heading: string;
  boxes: { page: number; box: number[] }[];
}
export interface Annotation { id: string; doc_id: string; page: number | null; rects: number[][]; quote: string; note: string; color: string }
export interface SelectionInfo { page: number; rects: number[][]; text: string; x: number; y: number }
export const HIGHLIGHT_COLORS: Record<string, string> = { yellow: "rgba(250,204,21,0.4)", green: "rgba(74,222,128,0.4)", blue: "rgba(96,165,250,0.4)", pink: "rgba(244,114,182,0.4)" };
