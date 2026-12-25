import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/lib/i18n";
import { deck, posts, renderAt, sec } from "@/test/deck";
import { drawSlides } from "@/test/drawSlides";
import { mockApi } from "@/test/mockApi";

const work = (id: string, kind: string, title: string, day: string) => ({ id, project_id: null, kind, title, head_version: 2, updated_at: `${day}T10:00:00Z` });
const WORKS = [work("r1", "report", "Leaves", "2025-03-04"), work("s1", "slides", "Rivers", "2025-05-06"), work("e1", "essay", "Bees", "2025-01-02")];
const html = (text: string) => new Response(`<!doctype html><html lang="en" dir="ltr"><head><style>body { margin: 0; }</style></head><body><main><header class="cover"><h1>${text}</h1></header></main></body></html>`, { headers: { "content-type": "text/html" } });
const down = () => new Response(JSON.stringify({ detail: "The disk is full." }), { status: 500, headers: { "content-type": "application/json" } });

const SLIDES = deck([sec("p1", "Where rivers begin", { layout: "title" }), sec("p2", "Deltas")]);
const start = (extra: Record<string, unknown> = {}) => {
  const mock = mockApi({
    "GET /api/v1/documents": WORKS, "GET /api/v1/documents/s1": { ...SLIDES, id: "s1" },
    "POST /api/v1/documents/s1/slides": ({ body }: { body: { ids: string[] } }) => drawSlides({ body: { sections: SLIDES.sections, ids: body.ids, theme_id: "bold-pitch" } }),
    "GET /api/v1/documents/r1/preview": () => html("A page about leaves"), "GET /api/v1/documents/e1/preview": () => html("A page about bees"), ...extra,
  });
  renderAt("/create");
  return mock;
};
const where = () => screen.getByTestId("where").textContent;
const list = () => screen.findByRole("list", { name: "Your work" });
const tile = async (name: string) => within(await list()).getByRole("link", { name }).closest("li")!;
const more = async (title: string) => within(within(await list()).getByRole("group", { name: title })).getByRole("button", { name: "More" });
/** What the drawings inside an element say. */
const drawn = (el: Element) => [...el.querySelectorAll("*")].map((e) => e.shadowRoot?.querySelector("h1, h2")?.textContent).filter(Boolean);

beforeEach(async () => { vi.unstubAllGlobals(); await initI18n("en"); });

describe("create", () => {
  it.each([["New presentation", "/create/new/presentation"], ["New document", "/create/new/document"]])("offers both kinds at once: %s is one click away", async (name, to) => {
    start();
    const kinds = await screen.findByRole("region", { name: "What are you making?" });
    expect(within(kinds).getAllByRole("button").map((b) => b.textContent)).toEqual(["New presentation", "New document"]);
    await userEvent.setup().click(within(kinds).getByRole("button", { name }));
    expect(where()).toBe(to);
  });

  it("lists your work, newest first, with what it is and when it was changed", async () => {
    start();
    expect(within(await list()).getAllByRole("link").map((x) => x.textContent)).toEqual(["Rivers", "Leaves", "Bees"]);
    expect(await tile("Rivers")).toHaveTextContent(/Presentation.*2025/);
    expect(await tile("Leaves")).toHaveTextContent(/Report.*2025/);
    await userEvent.setup().click(within(await list()).getByRole("link", { name: "Leaves" }));
    expect(where()).toBe("/create/r1");
  });

  it("shows each one as it looks: its first slide or its first page", async () => {
    const mock = start();
    const rivers = await tile("Rivers"), leaves = await tile("Leaves");
    await waitFor(() => expect(drawn(rivers)).toEqual(["Where rivers begin"]));
    await waitFor(() => expect(drawn(leaves)).toEqual(["A page about leaves"]));
    expect(posts(mock, "/slides")[0]!.body).toMatchObject({ ids: ["p1"] }); // the first slide only
    expect(within(await list()).getAllByRole("link")).toHaveLength(3); // the pictures add nothing to Tab through
  });

  it("draws a sketch with the title where a picture cannot be made", async () => {
    start({ "GET /api/v1/documents/r1/preview": down, "GET /api/v1/documents/s1": { ...SLIDES, id: "s1", sections: [] } });
    const leaves = await tile("Leaves"), rivers = await tile("Rivers");
    await waitFor(() => expect(leaves.querySelector("[aria-hidden]")).toHaveTextContent("Leaves"));
    await waitFor(() => expect(rivers.querySelector("[aria-hidden]")).toHaveTextContent("Rivers")); // no slides yet
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("asks before deleting, and goes on from the next one", async () => {
    let works = WORKS;
    const mock = start({ "GET /api/v1/documents": () => works, "DELETE /api/v1/documents/s1": () => { works = works.filter((x) => x.id !== "s1"); return { ok: true }; } });
    const user = userEvent.setup(), gone = () => mock.calls.filter((c) => c.method === "DELETE").map((c) => c.path);
    const choose = async () => { await user.click(await more("Rivers")); await user.click(await screen.findByRole("menuitem", { name: "Delete" })); return screen.findByRole("dialog", { name: "Delete “Rivers”?" }); };
    await user.click(within(await choose()).getByRole("button", { name: "Cancel" }));
    expect(gone()).toEqual([]);
    await user.click(within(await choose()).getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(within(await list()).queryByRole("link", { name: "Rivers" })).not.toBeInTheDocument());
    expect(gone()).toEqual(["/api/v1/documents/s1"]);
    await waitFor(async () => expect(within(await list()).getByRole("link", { name: "Leaves" })).toHaveFocus());
  });

  it("goes back to the start when the last one is deleted, and never takes the keyboard from where you went meanwhile", async () => {
    let works = WORKS.slice(0, 2), answer = () => {};
    const slowly = (id: string) => () => new Promise((ok) => { answer = () => { works = works.filter((x) => x.id !== id); ok({ ok: true }); }; });
    const mock = start({ "GET /api/v1/documents": () => works, "DELETE /api/v1/documents/r1": slowly("r1"), "DELETE /api/v1/documents/s1": slowly("s1") });
    const user = userEvent.setup();
    const remove = async (title: string, id: string) => {
      await user.click(await more(title));
      await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
      await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
      await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.path.endsWith(id))).toBe(true));
    };
    await remove("Leaves", "r1");
    const next = screen.getByRole("button", { name: "New document" });
    act(() => next.focus());
    answer();
    await waitFor(() => expect(screen.queryByRole("link", { name: "Leaves" })).not.toBeInTheDocument());
    expect(next).toHaveFocus();
    await remove("Rivers", "s1");
    answer();
    expect(await screen.findByRole("heading", { name: "Nothing made yet" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "New presentation" })).toHaveFocus());
  });

  it("shows that one is being deleted, and does not let it be asked for twice", async () => {
    let answer = () => {};
    const mock = start({ "DELETE /api/v1/documents/r1": () => new Promise((ok) => { answer = () => ok({ ok: true }); }) });
    const user = userEvent.setup();
    await user.click(await more("Leaves"));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await tile("Leaves")).toHaveAttribute("aria-busy", "true");
    expect(await tile("Rivers")).not.toHaveAttribute("aria-busy");
    await user.keyboard("{Enter}"); // the keyboard came back to its button
    expect(await screen.findByRole("menuitem", { name: "Delete" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    mock.routes["GET /api/v1/documents"] = WORKS.filter((x) => x.id !== "r1");
    act(() => answer());
    await waitFor(() => expect(screen.queryByRole("link", { name: "Leaves" })).not.toBeInTheDocument());
  });

  it("says when something was not deleted, and tries again", async () => {
    const mock = start({ "DELETE /api/v1/documents/r1": down });
    const user = userEvent.setup();
    await user.click(await more("Leaves"));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("“Leaves” was not deleted. The disk is full.");
    expect(within(await list()).getByRole("link", { name: "Leaves" })).toBeInTheDocument();
    mock.routes["DELETE /api/v1/documents/r1"] = { ok: true };
    mock.routes["GET /api/v1/documents"] = WORKS.filter((x) => x.id !== "r1");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(async () => expect(within(await list()).queryByRole("link", { name: "Leaves" })).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says what will stand here when nothing is made yet, and when the list cannot be loaded", async () => {
    const mock = start({ "GET /api/v1/documents": down });
    const user = userEvent.setup();
    const alert = await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "New document" })).toBeEnabled(); // making something new does not wait for it
    mock.routes["GET /api/v1/documents"] = [];
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Nothing made yet" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Your work" })).not.toBeInTheDocument();
  });
});
