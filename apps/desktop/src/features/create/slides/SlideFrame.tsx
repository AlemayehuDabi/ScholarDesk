import { memo, useLayoutEffect, useRef } from "react";
import { assetUrl } from "@/lib/assets";
import { cn } from "@/lib/cn";

/** `all: initial` keeps the app's type and colours out of the slide: only the theme decides how a slide looks. An empty
 *  part that can be edited is still one line tall. */
const HOST = ':host { all: initial; display: block; } .slide.t [data-ref]:not(img, table, .pic, .chart):empty::after { content: "\\200b"; }';

/** A slide as the export draws it, at any width: every size in it follows the frame. It lives in its own shadow root,
 *  so the app's styles cannot reach it and its styles cannot reach the app. `onPaint` runs after every drawing, before
 *  it is on screen. */
export const SlideFrame = memo(function SlideFrame({ html, css, rtl, docId, className, onPaint }: {
  html: string; css: string; rtl: boolean; docId: string; className?: string; onPaint?: (root: ShadowRoot) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const painted = useRef(onPaint);
  painted.current = onPaint;
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: "open" });
    const before = new Map([...root.querySelectorAll<HTMLImageElement>("img[data-asset]")].map((img) => [img.dataset.asset, img]));
    root.innerHTML = `<style>${HOST}${css}</style>${html}`;
    let alive = true;
    root.querySelectorAll<HTMLImageElement>("img[data-asset]").forEach((img) => {
      const old = before.get(img.dataset.asset);
      if (old?.src) { before.delete(img.dataset.asset); old.alt = img.alt; img.replaceWith(old); return; } // already decoded: typing never makes a picture blink
      void assetUrl(docId, img.dataset.asset ?? "").then((url) => { if (alive) img.src = url; }, () => undefined); // the alt text stays
    });
    painted.current?.(root);
    return () => { alive = false; };
  }, [html, css, docId]);
  return <div ref={host} dir={rtl ? "rtl" : "ltr"} className={cn("aspect-video w-full overflow-hidden", className)} />;
});
