import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { deck, posts, renderAt, THEMES } from "@/test/deck";
import { DOC, mockApi, sseResponse, type Mock } from "@/test/mockApi";
import { pickOption } from "@/test/select";

const section = { title: "Title", intent: "x", layout: "title", pictures: 0 };
const template = (id: string, label: string, collection: string, slides: number, settings = {}) => ({ id, label, kind: "slides", description: `${label}.`, theme: "dark-slides", settings, collection, audience: "", example: "", sections: Array.from({ length: slides }, () => section) });
const TEMPLATES = [
  template("lecture_slides", "Lecture", "core", 7, { slideCount: 16, tone: "friendly" }), template("one_pager", "One page", "studio", 1, { slideCount: 4 }),
  { ...template("essay", "Essay", "classic", 0), kind: "essay" },
];
const LECTURE = "Chalkboard lecture"; // the translated name of lecture_slides
const NO_MODEL = { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] };

const start = (extra: Record<string, unknown> = {}) => {
  const mock = mockApi({ "GET /api/v1/themes": THEMES, "GET /api/v1/templates": TEMPLATES, "GET /api/v1/documents": [], "POST /api/v1/documents": { ...deck([], 1), id: "s9" }, ...extra });
  renderAt("/create/new/presentation");
  return mock;
};
const made = (m: Mock) => posts(m, "/api/v1/documents")[0]?.body;
const prompt = () => screen.findByLabelText("Describe what you want");
const where = () => screen.getByTestId("where").textContent;
/** What the drawn slides of a part of the screen say. */
const drawn = (el: Element) => [...el.querySelectorAll("*")].flatMap((e) => (e.shadowRoot ? [e.shadowRoot.querySelector(".slide")!.textContent] : []));

beforeEach(async () => {
  vi.unstubAllGlobals();
  window.innerWidth = 1280;
  useUi.setState({ slidePanel: null, notesOpen: false, wide: false, menuOpen: false });
  await initI18n("en");
});

describe("starting a presentation", () => {
  it("is ready to type in, and Enter plans the outline with what was chosen", async () => {
    const mock = start();
    const user = userEvent.setup();
    expect(await prompt()).toHaveFocus();
    expect(screen.getByRole("button", { name: "Plan the outline" })).toBeDisabled(); // nothing to plan yet
    await user.keyboard("Water cycle, 7 slides");
    expect(screen.getByLabelText("Number of slides")).toHaveValue(7); // the number in the text counts while typing
    await pickOption(user, screen.getByLabelText("Tone"), "formal");
    await user.click(screen.getByRole("radio", { name: "Themes" }));
    await user.click(await screen.findByRole("radio", { name: "Dark slides" }));
    expect(made(mock)).toBeUndefined(); // nothing is stored before it is asked for
    await user.type(await prompt(), "{Enter}");
    await waitFor(() => expect(where()).toBe("/create/s9?request=Water+cycle%2C+7+slides"));
    expect(made(mock)).toMatchObject({ kind: "slides", template_id: null, theme_id: "dark-slides", settings: { slideCount: 7, tone: "formal" } });
  });

  it("keeps a number set by hand over one in the text", async () => {
    const mock = start();
    const user = userEvent.setup();
    const field = await screen.findByLabelText("Number of slides");
    await user.clear(field);
    await user.type(field, "16");
    await user.type(await prompt(), "Water cycle, 7 slides{Enter}");
    await waitFor(() => expect(made(mock)).toMatchObject({ settings: { slideCount: 16 } }));
  });

  it("starts blank without the AI, and keeps the title", async () => {
    const mock = start({ "GET /api/v1/models/engine": NO_MODEL });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Title"), "Rivers");
    await user.click(screen.getByRole("button", { name: "Start blank" }));
    await waitFor(() => expect(where()).toBe("/create/s9"));
    expect(made(mock)).toMatchObject({ kind: "slides", title: "Rivers" });
  });

  it("takes an idea into the text, to change before it is sent", async () => {
    const mock = start();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Pitch for a school recycling programme" }));
    await waitFor(async () => expect(await prompt()).toHaveFocus());
    expect(await prompt()).toHaveValue("Pitch for a school recycling programme");
    expect(made(mock)).toBeUndefined();
  });

  it("says why it could not be created, and keeps what was typed", async () => {
    start({ "POST /api/v1/documents": () => new Response(JSON.stringify({ detail: "The disk is full." }), { status: 507, headers: { "content-type": "application/json" } }) });
    const user = userEvent.setup();
    await user.type(await prompt(), "Rivers{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("The presentation could not be created. The disk is full.");
    expect(await prompt()).toHaveValue("Rivers");
    expect(screen.getByRole("button", { name: "Plan the outline" })).toBeEnabled();
  });
});

describe("the look", () => {
  it("shows real slides, large for the chosen look and small for every choice", async () => {
    start();
    const user = userEvent.setup();
    const preview = await screen.findByRole("img", { name: /Example slides/ });
    await waitFor(() => expect(drawn(preview)).toEqual(["example in bold-pitch: One", "example in bold-pitch: Two", "example in bold-pitch: Three"]));
    const tile = await screen.findByRole("radio", { name: LECTURE });
    await waitFor(() => expect(drawn(tile)).toEqual(["lecture_slides in dark-slides: One"]));
    expect(screen.queryByRole("radio", { name: "Essay" })).not.toBeInTheDocument(); // written documents have their own screen
    await user.click(tile);
    await waitFor(() => expect(drawn(screen.getByRole("img", { name: new RegExp(LECTURE) }))[0]).toBe("lecture_slides in dark-slides: One"));
    await user.click(screen.getByRole("button", { name: "See all slides" }));
    expect(within(await screen.findByRole("dialog", { name: LECTURE })).getAllByRole("img")).toHaveLength(3);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("radio", { name: "Themes" }));
    expect(screen.getByRole("radio", { name: "Dark slides" })).toBeChecked(); // the template's own
    expect(screen.queryByRole("radio", { name: "Academic" })).not.toBeInTheDocument(); // not made for slides
  });

  it("a template brings its slides, look and settings, and its number of slides is not a choice", async () => {
    const mock = start();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: LECTURE }));
    expect(screen.getByLabelText("Number of slides")).toHaveTextContent("7, from the template"); // what will be made, not the 16 in its settings
    await user.type(await prompt(), "Enzymes, 3 slides{Enter}");
    await waitFor(() => expect(made(mock)).toMatchObject({ template_id: "lecture_slides", theme_id: null, settings: { slideCount: 7, tone: "friendly" } }));
  });

  it("can be chosen with the arrow keys, from one Tab stop", async () => {
    start();
    const user = userEvent.setup();
    const none = await screen.findByRole("radio", { name: "No template" });
    await screen.findByRole("radio", { name: LECTURE });
    none.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: LECTURE })).toHaveFocus();
    expect(screen.getByRole("radio", { name: LECTURE })).toBeChecked();
    expect(within(screen.getByRole("radiogroup", { name: "Templates" })).getAllByRole("radio").filter((x) => x.tabIndex === 0)).toHaveLength(1);
    await user.keyboard("{Home}");
    expect(none).toBeChecked();
  });

  it("does not stand in the way when it cannot be loaded", async () => {
    const down = () => new Response("{}", { status: 500, headers: { "content-type": "application/json" } });
    const mock = start({ "GET /api/v1/templates": down, "GET /api/v1/example-slides": down });
    const user = userEvent.setup();
    expect(await screen.findByText(/templates and themes could not be loaded/)).toBeInTheDocument();
    expect(await screen.findByText(/preview could not be drawn/)).toBeInTheDocument();
    mock.routes["GET /api/v1/templates"] = TEMPLATES;
    await user.click(within(screen.getByText(/templates and themes could not be loaded/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("radio", { name: LECTURE })).toBeInTheDocument();
    await user.type(await prompt(), "Rivers{Enter}");
    await waitFor(() => expect(made(mock)).toBeDefined());
  });

  it("stands below the request in a small window, with the slides one click away", async () => {
    window.innerWidth = 900;
    start();
    const user = userEvent.setup();
    expect(await screen.findByRole("radio", { name: LECTURE })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Example slides/ })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Preview the slides" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Preview the slides" }));
    expect(await screen.findByRole("dialog", { name: "Example slides" })).toBeInTheDocument();
  });
});

describe("without a model", () => {
  const installed = { "GET /api/v1/models/engine": NO_MODEL, "GET /api/v1/models/installed": [{ id: "m1", name: "Small model" }] };

  it("starts an installed one on the spot, and nothing typed is lost", async () => {
    const mock = start({ ...installed, "POST /api/v1/models/activate": { jobId: "a1" }, "GET /api/v1/jobs/a1/events": sseResponse([["done", { result: {} }]]) });
    const user = userEvent.setup();
    await user.type(await prompt(), "Rivers{Enter}");
    expect(made(mock)).toBeUndefined(); // no empty presentation is left behind
    expect(screen.getByText(/Choose a model to plan the outline/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Choose a model" }));
    mock.routes["GET /api/v1/models/engine"] = { ...NO_MODEL, running: true, model_id: "m1" };
    await user.click(await screen.findByRole("menuitem", { name: "Small model" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Plan the outline" })).toBeEnabled());
    expect(posts(mock, "/models/activate")[0]!.body).toEqual({ id: "m1" });
    expect(await prompt()).toHaveValue("Rivers");
    expect(where()).toBe("/create/new/presentation");
  });

  it("says when one did not start, and lets you choose again", async () => {
    start({ ...installed, "POST /api/v1/models/activate": { jobId: "a1" }, "GET /api/v1/jobs/a1/events": sseResponse([["error", { error: "Not enough memory" }]]) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Choose a model" }));
    await user.click(await screen.findByRole("menuitem", { name: "Small model" }));
    expect(await screen.findByText(/did not start: Not enough memory/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a model" })).toBeEnabled();
  });

  it("waits for one that is loading", async () => {
    start({ "GET /api/v1/models/engine": { ...NO_MODEL, loading: "m1" } });
    expect(await screen.findByText(/Your model is loading/)).toBeInTheDocument();
    await userEvent.setup().type(await prompt(), "Rivers");
    expect(screen.getByRole("button", { name: "Plan the outline" })).toBeDisabled();
  });
});

describe("sources", () => {
  const LIBRARY = [DOC(), DOC({ id: "d2", title: "Chemistry", original_name: "chem.docx", pages: null }), DOC({ id: "d3", title: "History", status: "embedding" }), DOC({ id: "d4", title: "Broken", status: "error" })];

  it("finds documents by name, takes them all or one by one, and sends them along", async () => {
    start({ "GET /api/v1/library": LIBRARY });
    const user = userEvent.setup();
    await user.type(await prompt(), "Cells");
    await user.click(screen.getByRole("button", { name: "Add sources" }));
    expect(await screen.findByRole("checkbox", { name: "Biology" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "History" })).toBeDisabled(); // still being read
    expect(screen.queryByRole("checkbox", { name: "Broken" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("checkbox", { name: "Biology" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Chemistry" })).toBeChecked();
    await user.type(screen.getByLabelText("Search your documents"), "chem");
    expect(screen.queryByRole("checkbox", { name: "Biology" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear" })); // only what the search shows
    await user.type(screen.getByLabelText("Search your documents"), "xyz");
    expect(screen.getByText("No document has that name.")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Sources: 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove: Biology" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Plan the outline" }));
    await waitFor(() => expect(where()).toBe("/create/s9?request=Cells&src=d1"));
  });
});
