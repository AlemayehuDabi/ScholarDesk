import { act, render, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Document, Section } from "@/lib/document";
import { mockApi } from "@/test/mockApi";
import { slideKeys, useDrawnSlides } from "./drawing";
import { SlideFrame } from "./SlideFrame";

const URL_ = "POST /api/v1/documents/doc1/slides";
const sec = (id: string, over: Partial<Section> = {}): Section => ({ id, title: id, level: 1, layout: "title_bullets", blocks: [], notes: null, status: "done", intent: "", ...over });
const deck = (sections: Section[], themeId = "atlas"): Document => ({
  id: "doc1", kind: "slides", title: "Deck", subtitle: null, authors: null, language: "en", themeId, settings: { tone: "neutral" }, sections, bibliography: [], version: 1, updatedAt: "",
}) as Document;
type Body = { sections: Section[]; ids: string[]; theme_id: string };
const drawn = ({ body }: { body: unknown }) => {
  const b = body as Body;
  return { theme_id: b.theme_id, rtl: false, css: ".x{}", fonts: [], warnings: [], slides: b.ids.map((id) => ({ id, html: `<section>${b.theme_id}:${b.sections.find((s) => s.id === id)!.title}</section>`, size: 28, crowded: false })) };
};
const asked = (m: ReturnType<typeof mockApi>) => m.calls.filter((c) => c.path.endsWith("/slides")).map((c) => (c.body as Body).ids);

beforeEach(() => vi.unstubAllGlobals());

describe("drawn slides", () => {
  it("asks for the open slide first, then the rest, and later only for what changed", async () => {
    const m = mockApi({ [URL_]: drawn });
    const one = [sec("a"), sec("b"), sec("c")];
    const { result, rerender } = renderHook(({ s, theme }) => { const d = deck(s, theme); return useDrawnSlides(d, d.sections, 1); }, { initialProps: { s: one, theme: "atlas" } });
    await waitFor(() => expect(result.current.slide(2)?.html).toContain("atlas:c"));
    expect(asked(m)).toEqual([["b"], ["a", "c"]]);
    rerender({ s: [one[0]!, one[1]!, sec("c", { title: "new" })], theme: "atlas" });
    expect(result.current.slide(2)?.html).toContain("atlas:c"); // the last drawing stays until the new one is there
    await waitFor(() => expect(result.current.slide(2)?.html).toContain("atlas:new"));
    expect(asked(m)[2]).toEqual(["c"]);
    rerender({ s: one, theme: "chalk" });
    await waitFor(() => expect(result.current.slide(0)?.html).toContain("chalk:a"));
    rerender({ s: one, theme: "atlas" }); // back again: nothing left to draw
    expect(result.current.slide(0)?.html).toContain("atlas:a");
    expect(asked(m)).toHaveLength(5);
  });

  it("sends one request at a time while someone types", async () => {
    const m = mockApi({ [URL_]: drawn });
    const answer = globalThis.fetch;
    let open = 0, most = 0;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      most = Math.max(most, ++open);
      await new Promise((ok) => setTimeout(ok, 30));
      try { return await answer(...args); } finally { open -= 1; }
    });
    const { result, rerender } = renderHook(({ title }) => { const d = deck([sec("a", { title })]); return useDrawnSlides(d, d.sections, 0); }, { initialProps: { title: "t" } });
    for (const title of ["te", "tex", "text"]) await act(async () => { rerender({ title }); await new Promise((ok) => setTimeout(ok, 5)); });
    await waitFor(() => expect(result.current.slide(0)?.html).toContain("atlas:text"));
    expect(most).toBe(1);
    expect(asked(m).length).toBeLessThan(4);
  });

  it("keeps the last drawing when drawing fails, and tries again when asked", async () => {
    const m = mockApi({ [URL_]: drawn });
    const { result, rerender } = renderHook(({ title }) => { const d = deck([sec("a", { title })]); return useDrawnSlides(d, d.sections, 0); }, { initialProps: { title: "one" } });
    await waitFor(() => expect(result.current.slide(0)?.html).toContain("one"));
    m.routes[URL_] = () => new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
    rerender({ title: "two" });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.slide(0)?.html).toContain("one");
    m.routes[URL_] = drawn;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.slide(0)?.html).toContain("two"));
    expect(result.current.failed).toBe(false);
  });

  it("a slide's drawing depends on its place, and a divider on the dividers before it", () => {
    const h = sec("h", { layout: "section_header" });
    const [a, b] = [slideKeys(deck([sec("x"), h]), [sec("x"), h]), slideKeys(deck([h, h]), [h, h])];
    expect(a[1]).not.toBe(b[1]);
    expect(slideKeys(deck([h]), [h])).toEqual(slideKeys(deck([h]), [{ ...h }]));
  });

  it("puts the slide in its own shadow root and fetches its pictures with the session token", async () => {
    mockApi({ "GET /api/v1/documents/doc1/assets/sample%3Aleaves": () => new Response("png") });
    URL.createObjectURL = () => "blob:leaf"; // jsdom has none
    const { container } = render(<SlideFrame html='<section><img data-asset="sample:leaves" alt="Leaves"></section>' css=".slide{}" rtl docId="doc1" />);
    const host = container.firstElementChild!;
    expect(host).toHaveAttribute("dir", "rtl");
    expect(container.querySelector("img")).toBeNull();
    await waitFor(() => expect(host.shadowRoot!.querySelector("img")).toHaveAttribute("src", "blob:leaf"));
  });
});
