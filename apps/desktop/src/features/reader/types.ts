/** A document of the library, as the reader needs it. */
export interface ReaderDoc { id: string; title: string; mime: string | null; pages: number | null; status: string; error: string | null }

/** A passage as the library keeps it: what answers cite. Neighbours overlap a little and repeat their heading. */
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

/** A highlight and its note. `rects` are parts of the page (0 to 1), so they fit at every size. */
export interface Annotation { id: string; doc_id: string; page: number | null; rects: number[][]; quote: string; note: string; color: string; created_at?: string }

export const HIGHLIGHT_COLORS: Record<string, string> = { yellow: "rgba(226,178,60,0.45)", green: "rgba(84,190,120,0.38)", blue: "rgba(96,165,250,0.4)", pink: "rgba(238,120,170,0.38)" };

