import { memo, useLayoutEffect, useRef } from "react";
import { assetUrl } from "@/lib/assets";
import { cn } from "@/lib/cn";

/** `all: initial` keeps the app's type and colours out of the slide: only the theme decides how a slide looks. */
const HOST = ":host { all: initial; display: block; }";

/** A slide as the export draws it, at any width: every size in it follows the frame. It lives in its own shadow root,
 *  so the app's styles cannot reach it and its styles cannot reach the app. */
export const SlideFrame = memo(function SlideFrame({ html, css, rtl, docId, className }: { html: string; css: string; rtl: boolean; docId: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${HOST}${css}</style>${html}`;
    let alive = true;
    root.querySelectorAll<HTMLImageElement>("img[data-asset]").forEach((img) => {
      void assetUrl(docId, img.dataset.asset ?? "").then((url) => { if (alive) img.src = url; }, () => undefined); // the alt text stays
    });
    return () => { alive = false; };
  }, [html, css, docId]);
  return <div ref={host} dir={rtl ? "rtl" : "ltr"} className={cn("aspect-video w-full overflow-hidden", className)} />;
});
