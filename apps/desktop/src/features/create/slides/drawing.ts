import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, unwrap } from "@/lib/api";
import type { components } from "@/lib/api-types";
import { loadBytes } from "@/lib/assets";
import type { Document, Section } from "@/lib/document";

export type DrawnSlide = components["schemas"]["DrawnSlide"];
type DrawnSlides = components["schemas"]["DrawnSlides"];
type SlideFont = components["schemas"]["SlideFont"];

/** Everything one slide's drawing depends on. A slide is drawn again only when this changes. */
export function slideKeys(doc: Document, sections: Section[]): string[] {
  const deck = JSON.stringify([doc.themeId, doc.language, doc.title, doc.authors, doc.settings.citationStyle, doc.bibliography.length]);
  let part = 0;
  return sections.map((s, i) => {
    if (s.layout === "section_header") part += 1;
    return JSON.stringify([deck, i, s.layout === "section_header" ? part : 0, s]);
  });
}

const fonts = new Map<string, Promise<void>>();
/** Load the bundled fonts of a deck, so its slides look the same on a computer that does not have them. */
export function loadFonts(list: SlideFont[]): void {
  if (typeof FontFace === "undefined") return;
  for (const f of list) {
    if (fonts.has(f.file)) continue;
    fonts.set(f.file, loadBytes(`/api/v1/fonts/${encodeURIComponent(f.file)}`).then(async (bytes) => {
      document.fonts.add(await new FontFace(f.family, bytes, { style: f.italic ? "italic" : "normal", weight: "100 900" }).load());
    }).catch(() => { fonts.delete(f.file); })); // the next drawing tries again; until then the computer's own font is used
  }
}

export interface Drawing {
  css: string;
  rtl: boolean;
  /** The slide as it was last drawn, or undefined before its first drawing. */
  slide: (index: number) => DrawnSlide | undefined;
  /** Slides could not be drawn. The last drawing stays on screen. */
  failed: boolean;
  retry: () => void;
}

const KEEP = 400;

/** The deck's slides as the export draws them (D-027). Slides are asked for in turn: the open one first, then the rest;
 *  while one request runs, newer typing waits for it, so fast typing never queues up work. */
export function useDrawnSlides(doc: Document | null, sections: Section[], current: number, /** Only the open slide is needed. */ alone = false): Drawing {
  const keys = useMemo(() => (doc ? slideKeys(doc, sections) : []), [doc, sections]);
  const done = useRef(new Map<string, DrawnSlide>());
  const last = useRef(new Map<string, DrawnSlide>());
  const want = useRef({ doc, sections, keys, current, alone });
  want.current = { doc, sections, keys, current, alone };
  const busy = useRef(false), alive = useRef(true);
  const [sheet, setSheet] = useState({ css: "", rtl: false });
  const [failed, setFailed] = useState(false);
  const [, redraw] = useState(0);

  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (alive.current) {
        const w = want.current;
        const missing = w.keys.flatMap((k, i) => (done.current.has(k) || (w.alone && i !== w.current) ? [] : [i]));
        if (!w.doc || missing.length === 0) { setFailed(false); break; }
        const now = missing.includes(w.current) ? [w.current] : missing;
        const got = unwrap(await (await api()).POST("/api/v1/documents/{doc_id}/slides", {
          params: { path: { doc_id: w.doc.id } },
          body: { sections: w.sections as never, ids: now.map((i) => w.sections[i]!.id), theme_id: w.doc.themeId, branch: "main" },
        })) as DrawnSlides;
        if (!alive.current) return;
        const byId = new Map(got.slides.map((s) => [s.id, s]));
        for (const i of now) {
          const s = byId.get(w.sections[i]!.id);
          if (!s) throw new Error(`Slide ${i + 1} was not drawn`);
          done.current.set(w.keys[i]!, s);
          last.current.set(s.id, s);
        }
        if (done.current.size > KEEP) for (const k of [...done.current.keys()].slice(0, done.current.size - KEEP)) if (!w.keys.includes(k)) done.current.delete(k);
        loadFonts(got.fonts);
        setSheet((x) => (x.css === got.css && x.rtl === got.rtl ? x : { css: got.css, rtl: got.rtl }));
        redraw((n) => n + 1);
      }
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const wanted = alone ? current : null;
  useEffect(() => { void pump(); }, [keys, pump, wanted]);

  return {
    ...sheet, failed, retry: () => void pump(),
    slide: (i) => done.current.get(keys[i] ?? "") ?? last.current.get(sections[i]?.id ?? ""),
  };
}
