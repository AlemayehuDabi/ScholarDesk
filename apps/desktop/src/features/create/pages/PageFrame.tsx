import { memo, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { CLOSE, CLOSE_WIDTH, PAGE_WIDTH, type Sheet } from "./sheet";

/** One page of a written document as it is exported, at any width: a picture, so nothing on it can be clicked or reached
 *  with the keyboard. It lives in its own shadow root, so the app's styles cannot reach it and its styles cannot reach
 *  the app. Until there is a sheet it is a quiet grey one, as a slide still being drawn is. */
export const PageFrame = memo(function PageFrame({ sheet, page = 0, close = false, className, onPages }: {
  sheet: Sheet | undefined; /** From 0. */ page?: number; /** The start of the text, larger, for a small picture. */ close?: boolean; className?: string; /** How many pages the document fills. */ onPages?: (n: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { // every size on the page follows the frame
    const node = host.current;
    if (!node) return;
    const fit = () => node.style.setProperty("--k", String(node.clientWidth / (close ? CLOSE_WIDTH : PAGE_WIDTH)));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(node);
    return () => watch.disconnect();
  }, [close]);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node || !sheet) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: "open" });
    root.innerHTML = `<style>:host { all: initial; display: block; }${sheet.css}${close ? CLOSE : `main { margin-inline-start: ${-210 * page}mm; }`}</style><div class="sheet">${sheet.html}</div>`;
    Object.assign(root.lastElementChild as HTMLElement, { lang: sheet.lang, dir: sheet.rtl ? "rtl" : "ltr" });
    if (!onPages) return;
    let here = true;
    const count = () => { if (here) onPages(Math.max(1, Math.round((root.querySelector("main")?.scrollWidth ?? 0) / PAGE_WIDTH))); };
    count();
    void document.fonts?.ready.then(count); // the theme's own font may break the lines elsewhere
    return () => { here = false; };
  }, [sheet, page, close, onPages]);
  return <div ref={host} inert className={cn("relative overflow-hidden", sheet ? "bg-surface" : "bg-fill", close ? "aspect-[3/4]" : "aspect-[210/297]", className)} />;
});
