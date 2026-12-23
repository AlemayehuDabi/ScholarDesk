import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { deck, open, posts, SAVE, saves, sec } from "@/test/deck";
import { slideText } from "@/test/drawSlides";
import { DOC, sseResponse } from "@/test/mockApi";
import { pickOption } from "@/test/select";

const planned = () => deck([sec("p1", "Photosynthesis", { layout: "title" }), sec("p2", "Cycle", { layout: "title_bullets" }), sec("p3", "Summary", { layout: "closing" })], 1);
const title = (n: number) => screen.findByLabelText(`Slide ${n}, Title`);
const titles = () => screen.getAllByLabelText(/^Slide \d+, Title$/).map((x) => (x as HTMLTextAreaElement).value);

beforeEach(async () => {
  vi.unstubAllGlobals();
  window.innerWidth = 1280;
  useUi.setState({ slidePanel: null, notesOpen: false, wide: false, menuOpen: false });
  await initI18n("en");
});

describe("checking the outline", () => {
  it("shows each slide with its title, what it covers and its layout, and saves changes made in place", async () => {
    const mock = open(planned());
    const user = userEvent.setup();
    expect(await title(1)).toHaveValue("Photosynthesis");
    expect(screen.getByLabelText("Slide 2, What it should cover")).toHaveValue("About Cycle");
    expect(screen.queryByRole("button", { name: "Slide 2: Cycle" })).not.toBeInTheDocument(); // one list, not two
    await user.type(await title(2), " of carbon");
    await user.keyboard("{Enter}");
    expect(await title(3)).toHaveFocus(); // Enter goes on to the next title
    await pickOption(user, screen.getByLabelText("Layout, Slide 2"), "steps");
    await waitFor(() => expect(saves(mock).flatMap((s) => s.ops).at(-1)).toMatchObject({ op: "replace_section", section: { id: "p2", title: "Cycle of carbon", layout: "steps" } }), SAVE);
  });

  it("moves slides with the keyboard and the menu, and the keyboard stays with the slide", async () => {
    const mock = open(planned());
    const user = userEvent.setup();
    await user.click(await title(1));
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(titles()).toEqual(["Cycle", "Photosynthesis", "Summary"]));
    expect(await title(2)).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Move slide 3" }));
    expect(await screen.findByRole("menuitem", { name: /Move down/ })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("menuitem", { name: /Move up/ }));
    await waitFor(() => expect(titles()).toEqual(["Cycle", "Summary", "Photosynthesis"]));
    await waitFor(() => expect(saves(mock).flatMap((s) => s.ops).filter((o) => o.op === "move_section")).toHaveLength(2), SAVE);
  });

  it("removes a slide, and adds one where it is wanted with the keyboard in its title", async () => {
    const mock = open(planned());
    const user = userEvent.setup();
    await title(1);
    await user.click(screen.getByRole("button", { name: "Remove: Cycle" }));
    await waitFor(() => expect(titles()).toEqual(["Photosynthesis", "Summary"]));
    expect(screen.getByRole("button", { name: "Remove: Summary" })).toHaveFocus();
    await waitFor(() => expect(within(screen.getByRole("banner")).getByRole("button", { name: "Undo" })).toBeEnabled(), SAVE);
    await user.click(screen.getByRole("button", { name: "Move slide 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Add a slide below" }));
    await waitFor(() => expect(titles()).toEqual(["Photosynthesis", "", "Summary"]));
    await waitFor(async () => expect(await title(2)).toHaveFocus());
    await waitFor(() => expect(saves(mock).flatMap((s) => s.ops).map((o) => o.op)).toEqual(expect.arrayContaining(["delete_section", "insert_section"])), SAVE);
  });

  it("asks for a missing title before writing, and takes you to it", async () => {
    const mock = open(planned(), { "POST /api/v1/documents/doc1/generate": { jobId: "g1" }, "GET /api/v1/jobs/g1/events": sseResponse([["done", { result: { written: 3, failed: [], version: 4 } }]]) });
    const user = userEvent.setup();
    await user.clear(await title(2));
    await user.click(screen.getByRole("button", { name: "Write 3 slides" }));
    expect(await screen.findByText("Give this slide a title first.")).toBeInTheDocument();
    expect(await title(2)).toHaveFocus();
    expect(posts(mock, "/generate")).toHaveLength(0);
    await user.keyboard("The cycle");
    expect(screen.queryByText("Give this slide a title first.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Write 3 slides" }));
    await waitFor(() => expect(posts(mock, "/generate")).toHaveLength(1), SAVE);
  });

  it("opens one slide to write it by hand, and leads back", async () => {
    open(planned());
    const user = userEvent.setup();
    await title(1);
    await user.click(screen.getByRole("button", { name: "Open slide 2 to write it yourself" }));
    await waitFor(() => expect(slideText()).toContain("Cycle"));
    await user.click(within(screen.getByRole("region", { name: "Canvas" })).getByRole("button", { name: "Review the outline" }));
    expect(await screen.findByRole("heading", { name: "Check the outline" })).toBeInTheDocument();
  });

  it("offers a model instead of a button that cannot work", async () => {
    open(planned(), { "GET /api/v1/models/engine": { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] } });
    expect(await screen.findByRole("button", { name: "Choose a model" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Write 3 slides" })).not.toBeInTheDocument();
    expect(await title(1)).toBeEnabled(); // the outline can still be changed
  });
});

describe("sources in the assistant", () => {
  it("can still be added after the presentation was made, and are used for writing", async () => {
    useUi.setState({ slidePanel: "assistant" });
    const mock = open(planned(), { "GET /api/v1/library": [DOC()], "POST /api/v1/documents/doc1/generate": { jobId: "g1" }, "GET /api/v1/jobs/g1/events": sseResponse([["done", { result: { written: 3, failed: [], version: 2 } }]]) });
    const user = userEvent.setup();
    const assistant = within(await screen.findByRole("complementary", { name: "Assistant" }));
    await user.click(assistant.getByRole("button", { name: "Add sources" }));
    await user.click(await screen.findByRole("checkbox", { name: "Biology" }));
    await user.keyboard("{Escape}");
    expect(assistant.getByRole("button", { name: "Sources: 1" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/create/doc1?src=d1"); // kept when the page is reloaded
    await user.click(screen.getByRole("button", { name: "Write 3 slides" }));
    await waitFor(() => expect(posts(mock, "/generate")[0]?.body).toMatchObject({ doc_ids: ["d1"] }), SAVE);
  });
});
