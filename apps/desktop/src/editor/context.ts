import { createContext, use } from "react";

/** What the blocks on the page share with the page around them. */
export interface PaperTools {
  editable: boolean;
  /** Light ink on dark paper. */
  dark: boolean;
  /** The theme's colours for charts, in order. */
  colours: string[];
  /** What the export prints before the caption of a table, "Table: ". */
  tableWord: string;
  /** The chart whose numbers are open in the side panel. */
  chart: string | null;
  onChart: (blockId: string | null) => void;
  /** A picture that could not be added, or null once it was tried again. */
  onProblem: (text: string | null) => void;
}
export const PaperContext = createContext<PaperTools>({ editable: false, dark: false, colours: [], tableWord: "", chart: null, onChart: () => undefined, onProblem: () => undefined });
export const usePaper = () => use(PaperContext);
