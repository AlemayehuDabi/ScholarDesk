import type { Block, Section } from "@/lib/document";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const INK: Record<string, string> = { "dark-slides": "#e2e8f0" };

const line = (b: Block): string => {
  if (b.type === "bullets") return `<ul>${b.items.map((x, i) => `<li data-ref="${b.id}.${i}">${esc(x)}</li>`).join("")}</ul>`;
  return "text" in b ? `<p data-ref="${b.id}">${esc(b.text)}</p>` : "";
};
const thing = (b: Block): string => {
  if (b.type === "chart") return `<div class="el chart" data-ref="${b.id}" aria-label="${esc(b.chart.title ?? "")}"></div>`;
  if (b.type === "table") return `<table class="el" data-ref="${b.id}"><tr>${b.header.map((x, c) => `<th data-ref="${b.id}.-1.${c}">${esc(x)}</th>`).join("")}</tr>${b.rows.map((r, i) => `<tr>${r.map((x, c) => `<td data-ref="${b.id}.${i}.${c}">${esc(x)}</td>`).join("")}</tr>`).join("")}</table>`;
  return "";
};

/** Stands in for `POST /documents/{id}/slides`: the title and the blocks, with the marks the editor looks for (the real
 *  drawing is made by backend/scholardesk/render/html_slides.py and tested there). */
export function drawSlides({ body }: { body: unknown }): unknown {
  const b = body as { sections: Section[]; ids: string[]; theme_id: string };
  return {
    theme_id: b.theme_id, rtl: false, css: ".slide{}", fonts: [], warnings: [],
    slides: b.ids.map((id) => {
      const s = b.sections.find((x) => x.id === id)!;
      const text = s.blocks.map(line).join("");
      return {
        id, size: 28, crowded: false,
        html: `<section class="slide t" style="color:${INK[b.theme_id] ?? "#111111"}"><div class="el tx r-title"><h2 class="hd" data-ref="title">${esc(s.title)}</h2></div>${text ? `<div class="el tx r-body" data-ref="body">${text}</div>` : ""}${s.blocks.map(thing).join("")}</section>`,
      };
    }),
  };
}

/** Stands in for `GET /example-slides`: three slides that say which template and theme they show. */
export function exampleSlides({ url }: { url: URL }): unknown {
  const q = url.searchParams, theme_id = q.get("theme_id") ?? (q.get("template_id") ? "dark-slides" : "bold-pitch");
  const sections = ["One", "Two", "Three"].slice(0, Number(q.get("first") ?? 3)).map((x) => ({ id: x, title: `${q.get("template_id") ?? "example"} in ${theme_id}: ${x}`, blocks: [] }));
  return drawSlides({ body: { sections, ids: sections.map((x) => x.id), theme_id } });
}

/** What the open slide shows: the drawing, with the text being typed in place of what it covers. */
export function slideText(): string {
  const canvas = document.querySelector(".sd-canvas");
  const drawn = [...(canvas?.querySelectorAll("*") ?? [])].map((e) => e.shadowRoot?.querySelector(".slide")).find(Boolean);
  const seen = [...(drawn?.querySelectorAll<HTMLElement>("[data-ref]") ?? [])].filter((e) => e.style.visibility !== "hidden" && !e.querySelector("[data-ref]"));
  return [...seen.map((e) => e.textContent), canvas?.querySelector(".sd-live .ProseMirror")?.textContent].filter(Boolean).join(" | ");
}
