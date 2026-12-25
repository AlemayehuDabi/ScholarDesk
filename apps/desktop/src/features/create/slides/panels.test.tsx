import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Section } from "@/lib/document";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { deck, open, OPS, para, posts, saves, sec, slide } from "@/test/deck";
import { slideText } from "@/test/drawSlides";
import { sseResponse } from "@/test/mockApi";
import { pickOption } from "@/test/select";

beforeEach(async () => {
  vi.unstubAllGlobals();
  window.innerWidth = 1280;
  useUi.setState({ slidePanel: null, notesOpen: false, wide: false, menuOpen: false });
  await initI18n("en");
});
const DOC = "GET /api/v1/documents/doc1", VERSIONS = "GET /api/v1/documents/doc1/versions";
const panel = (name: string) => screen.findByRole("complementary", { name });
const canvas = () => screen.getByRole("region", { name: "Canvas" });
const chip = (name: string) => screen.findByRole("button", { name });

describe("a suggested change", () => {
  const change = { blockId: "a", before: para("a", "A long introduction to plants"), after: [para("a", "A short introduction to plants")], inline: [], droppedCitations: [] };
  const suggest = (extra = {}) => open(deck([slide("A long introduction to plants"), sec("p2", "Cycle", { status: "done", blocks: [para("c", "Carbon")] })]), {
    "POST /api/v1/documents/doc1/refine": { jobId: "r1" },
    "GET /api/v1/jobs/r1/events": () => sseResponse([["done", { result: { baseVersion: 3, selection: { sectionId: "p1", blockIds: ["a"], snippet: null }, instruction: "Shorter", changes: [change], skipped: [] } }]]),
    "POST /api/v1/documents/doc1/refine/apply": deck([slide("A short introduction to plants"), sec("p2", "Cycle", { status: "done", blocks: [para("c", "Carbon")] })], 4), ...extra,
  });
  const ask = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await chip("Assistant"));
    await user.type(await screen.findByLabelText("Ask for a change to this slide"), "Shorter{Enter}");
  };

  it("is shown on the slide before it is accepted, next to how it was, and saves nothing", async () => {
    const mock = suggest();
    const user = userEvent.setup();
    await ask(user);
    const bar = await screen.findByRole("toolbar", { name: "Suggested change" });
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | A short introduction to plants"));
    expect(within(canvas()).queryByRole("button", { name: /^Text:/ })).not.toBeInTheDocument(); // only to look at until it is decided
    await user.click(within(bar).getByRole("radio", { name: "Before" }));
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | A long introduction to plants"));
    const card = screen.getByRole("region", { name: "Suggestion for slide 1" });
    expect(within(card).getByText("long").closest("del")).not.toBeNull();
    expect(within(card).getByText("short").closest("ins")).not.toBeNull();
    expect(posts(mock, "/apply")).toHaveLength(0);
    expect(saves(mock)).toHaveLength(0);
  });

  it("can be decided from the bar above the slide when the assistant is closed", async () => {
    const mock = suggest();
    const user = userEvent.setup();
    await ask(user);
    await screen.findByRole("toolbar", { name: "Suggested change" });
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    await user.click(within(screen.getByRole("toolbar", { name: "Suggested change" })).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(posts(mock, "/apply")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Suggested change" })).not.toBeInTheDocument());
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | A short introduction to plants"));
  });

  it("sends a double click once, and says when the app does not answer", async () => {
    const mock = suggest();
    const user = userEvent.setup();
    await ask(user);
    mock.routes["POST /api/v1/documents/doc1/refine/apply"] = () => { throw new TypeError("Failed to fetch"); };
    await user.dblClick(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText(/ScholarDesk is not answering/)).toBeInTheDocument();
    expect(posts(mock, "/apply").length).toBeLessThanOrEqual(2); // one try for each click that came after an answer
    let answer: (v: unknown) => void = () => {};
    mock.calls.length = 0;
    mock.routes["POST /api/v1/documents/doc1/refine/apply"] = () => new Promise((r) => { answer = r; });
    await user.dblClick(screen.getByRole("button", { name: "Accept" }));
    expect(posts(mock, "/apply")).toHaveLength(1);
    expect(screen.queryByText(/changed since this was proposed/)).not.toBeInTheDocument();
    answer(undefined);
  });

  it("leaves the other slides editable, and leads back to the slide it is for", async () => {
    suggest();
    const user = userEvent.setup();
    await ask(user);
    await screen.findByRole("toolbar", { name: "Suggested change" });
    await user.click(await chip("Slide 2: Cycle"));
    expect(screen.queryByRole("toolbar", { name: "Suggested change" })).not.toBeInTheDocument();
    expect(await within(canvas()).findByRole("button", { name: "Text: Carbon" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the slide" }));
    expect(await screen.findByRole("toolbar", { name: "Suggested change" })).toBeInTheDocument();
  });
});

describe("the assistant without a model", () => {
  const engine = (over: object) => ({ "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [], ...over } });

  it("says to choose one and offers it, while the slides can still be edited", async () => {
    const mock = open(deck(), engine({}));
    const user = userEvent.setup();
    await user.click(await chip("Assistant"));
    await user.type(await screen.findByLabelText("Ask for a change to this slide"), "Shorter{Enter}");
    expect(posts(mock, "/refine")).toHaveLength(0); // not sent to fail
    expect(screen.getByLabelText("Ask for a change to this slide")).toHaveValue("Shorter"); // and not lost
    expect(await within(canvas()).findByRole("button", { name: "Text: An introduction" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Choose a model" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/models");
  });

  it("does not tell anyone to choose a model while theirs is still loading", async () => {
    open(deck(), engine({ loading: "qwen3-4b-q4km" }));
    const user = userEvent.setup();
    await user.click(await chip("Assistant"));
    expect(await screen.findByText(/Your model is loading/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose a model" })).not.toBeInTheDocument();
  });
});

it("the Style menu rewrites the slide in one step, and holds the deck's own settings", async () => {
  const mock = open(deck(), { "POST /api/v1/documents/doc1/refine": { jobId: "r3" }, "GET /api/v1/jobs/r3/events": sseResponse([["error", { error: "x" }]]) });
  const user = userEvent.setup();
  await user.click(await chip("Assistant"));
  await user.click(await screen.findByRole("button", { name: /^Style/ }));
  const menu = await screen.findByRole("dialog", { name: "Style" });
  await pickOption(user, within(menu).getByRole("combobox", { name: /^Length/ }), "-1");
  await user.click(within(menu).getByRole("button", { name: "Rewrite this slide" }));
  await waitFor(() => expect(posts(mock, "/refine")).toHaveLength(1));
  expect((posts(mock, "/refine")[0]!.body as { controls: { length: number } }).controls.length).toBeLessThan(0);
});

describe("history", () => {
  const v = (version: number, over: object = {}) => ({ version, author: "user", created_at: `2026-12-09T10:0${version}:00Z`, kind: "edit", branch: "main", parent: version - 1, summary: {}, label: "", change: { what: "edited", at: [1], name: "" }, back_to: null, ...over });
  const list = [v(3), v(2, { author: "ai:refine" }), v(1, { kind: "create", change: null })];
  const older = deck([slide("How it was")], 2);
  const start = (extra = {}) => open(deck([slide("How it is")]), { [DOC]: ({ url }: { url: URL }) => (url.searchParams.get("version") === "2" ? older : deck([slide("How it is")])), [VERSIONS]: list, ...extra });

  it("says what happened in words, shows a version on the slide, and restores only when asked", async () => {
    const mock = start({ "POST /api/v1/documents/doc1/revert": deck([slide("How it was")], 4) });
    const user = userEvent.setup();
    await user.click(await chip("History"));
    const side = await panel("History");
    expect(await within(side).findByRole("button", { name: "Slide 1 edited" })).toHaveAttribute("aria-pressed", "true"); // now
    expect(within(side).getByRole("button", { name: "Presentation created" })).toBeInTheDocument();
    await user.click(within(side).getByRole("button", { name: "Slide 1 rewritten" }));
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | How it was"));
    const bar = screen.getByRole("toolbar", { name: "Older version" });
    expect(within(canvas()).queryByRole("button", { name: /^Text:/ })).not.toBeInTheDocument();
    expect(posts(mock, "/revert")).toHaveLength(0);
    expect(screen.queryByText("How do you want to start?")).not.toBeInTheDocument();
    await user.click(within(bar).getByRole("button", { name: /^Back to now/ }));
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | How it is"));
    await user.click(within(side).getByRole("button", { name: "Slide 1 rewritten" }));
    await user.click(within(await screen.findByRole("toolbar", { name: "Older version" })).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(posts(mock, "/revert")[0]?.body).toEqual({ version: 2 }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Older version" })).not.toBeInTheDocument());
    await waitFor(() => expect(slideText()).toBe("Photosynthesis | How it was"));
  });

  it("says when a version was not restored, and tries again", async () => {
    const mock = start({ "POST /api/v1/documents/doc1/revert": () => new Response(JSON.stringify({ detail: "The disk is full." }), { status: 500, headers: { "content-type": "application/json" } }) });
    const user = userEvent.setup();
    await user.click(await chip("History"));
    await user.click((await within(await panel("History")).findAllByRole("button", { name: /^Restore the version from/ }))[0]!);
    const alert = await screen.findByText(/The version was not restored/);
    expect(alert).toBeInTheDocument();
    mock.routes["POST /api/v1/documents/doc1/revert"] = deck([slide("How it was")], 4);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(posts(mock, "/revert")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(/The version was not restored/)).not.toBeInTheDocument());
  });

  it("offers to load again when it cannot be read", async () => {
    const mock = start({ [VERSIONS]: () => new Response("{}", { status: 500 }) });
    const user = userEvent.setup();
    await user.click(await chip("History"));
    const side = await panel("History");
    await within(side).findByText("The history could not be loaded.");
    mock.routes[VERSIONS] = list;
    await user.click(within(side).getByRole("button", { name: "Try again" }));
    expect(await within(side).findByRole("button", { name: "Slide 1 edited" })).toBeInTheDocument();
  });

  it("compares two versions slide against slide, and counts exactly the slides it lists", async () => {
    const [a, b, c]: Section[] = [slide("How it was"), sec("p2", "Cycle", { status: "done", blocks: [para("c", "Carbon")] }), sec("p3", "Light", { status: "done", blocks: [para("d", "Sun")] })];
    const then = deck([a!, b!, c!], 2), now = deck([slide("How it is"), b!, sec("p4", "Water", { status: "done", blocks: [para("e", "Rain")] })]);
    open(now, { [DOC]: ({ url }: { url: URL }) => (url.searchParams.get("version") === "2" ? then : now), [VERSIONS]: list });
    const user = userEvent.setup();
    await user.click(await chip("History"));
    await user.click(within(await panel("History")).getByRole("button", { name: "Compare" }));
    const dialog = await screen.findByRole("dialog", { name: "Compare versions" });
    expect(await within(dialog).findByText("Slides that differ: 3")).toBeInTheDocument();
    const slides = within(within(dialog).getByRole("list", { name: "Slides that differ" })).getAllByRole("button");
    expect(slides.map((x) => x.textContent)).toEqual(["1PhotosynthesisChanged", "3LightRemoved", "3WaterAdded"]);
    expect(within(dialog).getByText("was").closest("del")).not.toBeNull();
    await user.click(slides[2]!);
    expect(within(dialog).getByText("This slide did not exist yet")).toBeInTheDocument();
  });
});

describe("insert from data", () => {
  const FROM = "POST /api/v1/documents/doc1/blocks/from-data";
  const filled = (version: number) => deck([slide("Rain", { blocks: [para("a", "Rain"), { id: "t", type: "table", caption: null, header: ["Month", "mm"], rows: [["May", "3"]] }] })], version);
  const start = (route: unknown) => open(deck([slide("Rain")]), { [FROM]: route });
  const dialog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await chip("More"));
    await user.click(await screen.findByRole("menuitem", { name: "Insert from data" }));
    return screen.findByRole("dialog", { name: "Table or chart from data" });
  };

  it("shows the slide with the data on it while it is being pasted, and saves only when inserted", async () => {
    const mock = start(({ body }: { body: { dry_run?: boolean } }) => filled(body.dry_run ? 3 : 4));
    const user = userEvent.setup();
    const box = await dialog(user);
    await user.type(within(box).getByLabelText("Data"), "Month,mm{Enter}May,3");
    expect(await within(box).findByText("This is how the slide will look.")).toBeInTheDocument();
    expect(posts(mock, "/from-data").every((c) => (c.body as { dry_run: boolean }).dry_run)).toBe(true);
    await user.click(within(box).getByRole("button", { name: "Insert table" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts(mock, "/from-data").at(-1)!.body).toMatchObject({ kind: "table", section_id: "p1", dry_run: false });
  });

  it("reads a CSV file, and says at once when the data does not fit a chart", async () => {
    const mock = start(({ body }: { body: { kind: string } }) => (body.kind === "chart" ? new Response(JSON.stringify({ detail: "No numeric columns were found to chart." }), { status: 422, headers: { "content-type": "application/json" } }) : filled(3)));
    const user = userEvent.setup();
    const box = await dialog(user);
    await user.upload(within(box).getByLabelText("Open a CSV file", { selector: "input" }), new File(["Month,mm\nMay,3\n"], "rain.csv", { type: "text/csv" }));
    await waitFor(() => expect(within(box).getByLabelText("Data")).toHaveValue("Month,mm\nMay,3\n"));
    await user.click(within(box).getByRole("radio", { name: "Line" }));
    expect(await within(box).findByRole("alert")).toHaveTextContent("No numeric columns");
    expect(within(box).getByRole("button", { name: "Insert chart" })).toBeDisabled();
    expect(mock.calls.filter((c) => `${c.method} ${c.path}` === OPS)).toHaveLength(0);
  });
});
