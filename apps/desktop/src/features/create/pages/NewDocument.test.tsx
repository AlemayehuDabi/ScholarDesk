import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { deck, posts, renderAt, THEMES } from "@/test/deck";
import { DOC, mockApi, type Mock } from "@/test/mockApi";
import { pickOption } from "@/test/select";

const template = (id: string, label: string, kind: string, theme: string, settings = {}, sections = [{ title: "Introduction", intent: `What the ${id} is about`, layout: null, pictures: 0 }]) => ({ id, label, kind, description: `${label}.`, theme, settings, collection: "classic", audience: "students", example: "", sections });
const TEMPLATES = [
  template("lab_report", "Lab report", "report", "academic", { targetWords: 1500, tone: "formal" }), template("essay", "Essay", "essay", "editorial", { targetWords: 1200, tone: "neutral" }),
  template("lecture_slides", "Chalkboard lecture", "slides", "bold-pitch"),
];
const LOOKS = [...THEMES, { ...THEMES[2]!, id: "editorial", name: "Editorial", kinds: ["essay"] }];
const NO_MODEL = { found: true, path: "/x", running: false, model_id: null, loading: null, log_tail: "", backends: [] };
const down = () => new Response(JSON.stringify({ detail: "The disk is full." }), { status: 507, headers: { "content-type": "application/json" } });
/** Stands in for a template's web page: it says which template and theme it shows, and its section is still empty. */
const preview = (id: string) => ({ url }: { url: URL }) => new Response(`<!doctype html><html lang="en" dir="ltr"><head><style>main { padding: 28mm 25mm; }</style></head><body><main><header class="cover"><h1>${id} in ${url.searchParams.get("theme_id") ?? "its own theme"}</h1></header><section><h2>Introduction</h2></section></main></body></html>`, { headers: { "content-type": "text/html" } });

const start = (extra: Record<string, unknown> = {}) => {
  const mock = mockApi({
    "GET /api/v1/themes": LOOKS, "GET /api/v1/templates": TEMPLATES, "GET /api/v1/documents": [], "POST /api/v1/documents": { ...deck([], 1), id: "d9", kind: "report" },
    ...Object.fromEntries(TEMPLATES.map((x) => [`GET /api/v1/templates/${x.id}/preview`, preview(x.id)])), ...extra,
  });
  renderAt("/create/new/document");
  return mock;
};
const made = (m: Mock) => posts(m, "/api/v1/documents")[0]?.body;
const prompt = () => screen.findByLabelText("Describe what you want");
const where = () => screen.getByTestId("where").textContent;
/** What the drawn pages of a part of the screen say. */
const drawn = (el: Element) => [...el.querySelectorAll("*")].flatMap((e) => (e.shadowRoot ? [[...e.shadowRoot.querySelectorAll("h1, h2, p")].map((x) => x.textContent).join(" / ")] : []));

beforeEach(async () => {
  vi.unstubAllGlobals();
  window.innerWidth = 1280;
  useUi.setState({ wide: false, menuOpen: false });
  await initI18n("en");
});

describe("starting a document", () => {
  it("is ready to type in, and Enter plans the outline with what was chosen", async () => {
    const mock = start();
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "What do you need to write?" })).toBeInTheDocument();
    expect(await prompt()).toHaveFocus();
    expect(screen.getByRole("button", { name: "Plan the outline" })).toBeDisabled(); // nothing to plan yet
    await user.keyboard("Water cycle");
    await pickOption(user, screen.getByLabelText("Length (words)"), "3000");
    await pickOption(user, screen.getByLabelText("Reading level"), "school");
    await user.click(screen.getByRole("radio", { name: "Themes" }));
    await user.click(await screen.findByRole("radio", { name: "Editorial" }));
    expect(made(mock)).toBeUndefined(); // nothing is stored before it is asked for
    await user.type(await prompt(), "{Shift>}{Enter}{/Shift}for class 9{Enter}");
    await waitFor(() => expect(where()).toBe("/create/d9?request=Water+cycle%0Afor+class+9"));
    expect(made(mock)).toMatchObject({ kind: "report", template_id: null, theme_id: "editorial", settings: { targetWords: 3000, readingLevel: "school" } });
  });

  it("creates it from a template with its defaults, the request and the chosen sources", async () => {
    const mock = start({ "GET /api/v1/library": [DOC()] });
    const user = userEvent.setup();
    expect(await screen.findByRole("radio", { name: "Lab report" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Chalkboard lecture" })).not.toBeInTheDocument(); // slide templates belong to presentations
    await user.click(screen.getByRole("radio", { name: "Lab report" }));
    expect(screen.getByLabelText("Length (words)")).toHaveTextContent("About 1500 words"); // the template's own
    await user.type(await prompt(), "Osmosis in potato cells");
    await user.click(screen.getByRole("button", { name: "Add sources" }));
    await user.click(await screen.findByRole("checkbox", { name: "Biology" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Remove: Biology" }));
    expect(await prompt()).toHaveFocus(); // the button went with its source; the keyboard goes back to the text
    await user.click(screen.getByRole("button", { name: "Add sources" }));
    await user.click(await screen.findByRole("checkbox", { name: "Biology" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Plan the outline" }));
    await waitFor(() => expect(where()).toBe("/create/d9?request=Osmosis+in+potato+cells&src=d1"));
    expect(made(mock)).toMatchObject({ template_id: "lab_report", kind: "report", theme_id: null, settings: { targetWords: 1500, tone: "formal" } });
  });

  it("takes an idea into the text, to change before it is sent", async () => {
    const mock = start();
    await userEvent.setup().click(await screen.findByRole("button", { name: "A one-page CV for a junior data analyst role" }));
    await waitFor(async () => expect(await prompt()).toHaveFocus());
    expect(await prompt()).toHaveValue("A one-page CV for a junior data analyst role");
    expect(made(mock)).toBeUndefined();
  });

  it("offers the ideas in a menu where the window is small, and leaves the keyboard in the text", async () => {
    window.innerWidth = 900;
    const mock = start();
    const user = userEvent.setup();
    await prompt();
    await user.click(screen.getByRole("button", { name: "Examples" }));
    await user.click(await screen.findByRole("menuitem", { name: "A one-page CV for a junior data analyst role" }));
    await waitFor(async () => expect(await prompt()).toHaveFocus());
    expect(await prompt()).toHaveValue("A one-page CV for a junior data analyst role");
    expect(made(mock)).toBeUndefined();
  });

  it("can be started blank without a model, and keeps the title and the template", async () => {
    const mock = start({ "GET /api/v1/models/engine": NO_MODEL });
    const user = userEvent.setup();
    expect(await screen.findByText(/Choose a model to plan the outline/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a model" })).toBeEnabled();
    await user.type(await prompt(), "Rivers{Enter}");
    expect(made(mock)).toBeUndefined(); // no empty document is left behind
    await user.type(screen.getByLabelText("Title"), "Rivers of Asia");
    await user.click(await screen.findByRole("radio", { name: "Essay" }));
    await user.click(screen.getByRole("button", { name: "Start blank" }));
    await waitFor(() => expect(where()).toBe("/create/d9"));
    expect(made(mock)).toMatchObject({ kind: "essay", template_id: "essay", title: "Rivers of Asia" });
  });

  it("says that it is saving while the document is being made", async () => {
    let answer = () => {};
    start({ "POST /api/v1/documents": () => new Promise((ok) => { answer = () => ok(down()); }) });
    const user = userEvent.setup();
    await user.type(await prompt(), "Rivers{Enter}");
    expect(await screen.findByText("Saving…")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Start blank" })).toBeDisabled(); // not two documents
    act(() => answer());
    expect(await screen.findByText("Not saved yet")).toBeInTheDocument();
  });

  it("says why it could not be created, and keeps the text and the keyboard in it", async () => {
    start({ "POST /api/v1/documents": down });
    const user = userEvent.setup();
    await user.type(await prompt(), "Rivers{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("The document could not be created. The disk is full.");
    expect(await prompt()).toHaveValue("Rivers");
    await waitFor(async () => expect(await prompt()).toHaveFocus());
    expect(screen.getByRole("button", { name: "Plan the outline" })).toBeEnabled();
  });

  it("has the window to itself; the lamp opens the app's menu over it", async () => {
    start();
    const user = userEvent.setup();
    await prompt();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    await user.click(within(await screen.findByRole("navigation", { name: "Main" })).getByRole("link", { name: "Create" }));
    expect(where()).toBe("/create");
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument(); // back beside the page
  });
});

describe("the look", () => {
  it("shows real pages, large for the chosen look and small for every choice", async () => {
    start();
    const user = userEvent.setup();
    const large = await screen.findByRole("img", { name: /Example document/ });
    await waitFor(() => expect(drawn(large)[0]).toMatch(/^lab_report in academic/)); // the usual look on an example
    const tile = await screen.findByRole("radio", { name: "Essay" });
    await waitFor(() => expect(drawn(tile)).toEqual(["essay in its own theme / Introduction / What the essay is about"])); // an empty section says what it is for
    await user.click(tile);
    await waitFor(() => expect(drawn(screen.getByRole("img", { name: /Essay/ }))[0]).toMatch(/^essay in its own theme/));
    await user.type(screen.getByLabelText("Title"), "Rivers of Asia");
    expect(drawn(screen.getByRole("img", { name: /Essay/ }))[0]).toMatch(/^Rivers of Asia \/ Introduction/);
    expect(drawn(tile)[0]).toMatch(/^essay in/); // the choices keep their names
    await user.click(screen.getByRole("button", { name: "See all pages" }));
    const page = within(await screen.findByRole("dialog", { name: "Essay" })).getByRole("img", { name: "Page 1" });
    expect(document.activeElement).toContainElement(page); // the arrow keys scroll the pages
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("radio", { name: "Themes" }));
    const themes = screen.getByRole("radiogroup", { name: "Theme" });
    expect(within(themes).getAllByRole("radio").map((x) => x.getAttribute("aria-label"))).toEqual(["Editorial", "Academic"]); // made for essays first; none made only for slides
    expect(within(themes).getByRole("radio", { name: "Editorial" })).toBeChecked(); // the template's own
    await waitFor(() => expect(drawn(within(themes).getByRole("radio", { name: "Academic" }))[0]).toMatch(/^essay in academic/));
  });

  it("a new template brings its own theme; without a template a theme chosen by hand stays", async () => {
    const mock = start();
    const user = userEvent.setup();
    const go = async (tab: string, name: string) => { await user.click(screen.getByRole("radio", { name: tab })); await user.click(await screen.findByRole("radio", { name })); };
    await screen.findByRole("radio", { name: "Essay" });
    await go("Templates", "Essay");
    await go("Themes", "Academic");
    await go("Templates", "Lab report");
    await user.click(screen.getByRole("radio", { name: "Themes" }));
    expect(screen.getByRole("radio", { name: "Academic" })).toBeChecked(); // now because it is the lab report's
    await user.click(screen.getByRole("radio", { name: "Editorial" }));
    await go("Templates", "No template");
    await user.type(await prompt(), "Rivers{Enter}");
    await waitFor(() => expect(made(mock)).toMatchObject({ kind: "report", template_id: null, theme_id: "editorial" }));
  });

  it("can be chosen with the arrow keys, from one Tab stop", async () => {
    start();
    const user = userEvent.setup();
    await screen.findByRole("radio", { name: "Essay" });
    const none = screen.getByRole("radio", { name: "No template" });
    none.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Essay" })).toHaveFocus(); // by name: Essay, Lab report
    expect(screen.getByRole("radio", { name: "Essay" })).toBeChecked();
    expect(within(screen.getByRole("radiogroup", { name: "Templates" })).getAllByRole("radio").filter((x) => x.tabIndex === 0)).toHaveLength(1);
    await user.keyboard("{End}");
    expect(screen.getByRole("radio", { name: "Lab report" })).toBeChecked();
    await user.keyboard("{Home}");
    expect(none).toBeChecked();
  });

  it("does not stand in the way when the look cannot be loaded, says it once, and brings everything back on one try", async () => {
    const mock = start({ "GET /api/v1/templates": down, "GET /api/v1/templates/lab_report/preview": down });
    const user = userEvent.setup();
    const trouble = await screen.findByRole("alert");
    expect(trouble).toHaveTextContent("The templates and themes could not be loaded.");
    await waitFor(() => expect(mock.calls.some((x) => x.path.endsWith("/preview"))).toBe(true));
    await waitFor(() => expect(screen.queryByRole("img")).not.toBeInTheDocument()); // no grey sheet that waits for ever
    expect(screen.getAllByRole("alert")).toEqual([trouble]);
    mock.routes["GET /api/v1/templates"] = TEMPLATES;
    mock.routes["GET /api/v1/templates/lab_report/preview"] = preview("lab_report");
    await user.click(within(trouble).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("radio", { name: "Essay" })).toBeInTheDocument();
    await waitFor(() => expect(drawn(screen.getByRole("img", { name: /Example document/ }))[0]).toMatch(/^lab_report/));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.type(await prompt(), "Rivers{Enter}");
    await waitFor(() => expect(made(mock)).toBeDefined());
  });

  it("stands below the request in a small window, with the pages one click away", async () => {
    window.innerWidth = 900;
    start();
    const user = userEvent.setup();
    expect(await screen.findByRole("radio", { name: "Essay" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Example document/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Written on this computer/)).toBeInTheDocument();
    // the keyboard goes through the buttons in the order they stand: the main one last
    expect(screen.getByRole("button", { name: "Start blank" }).compareDocumentPosition(screen.getByRole("button", { name: "Plan the outline" }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await waitFor(() => expect(screen.getByRole("button", { name: "Preview the pages" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Preview the pages" }));
    expect(await screen.findByRole("dialog", { name: "Example document" })).toBeInTheDocument();
  });

  it.each([1280, 900])("says when the pages cannot be drawn, names each choice, and draws them all on another try (%i wide)", async (wide) => {
    window.innerWidth = wide;
    const mock = start(Object.fromEntries(["lab_report", "essay"].map((id) => [`GET /api/v1/templates/${id}/preview`, down])));
    const user = userEvent.setup();
    const trouble = await screen.findByRole("alert");
    expect(trouble).toHaveTextContent("The preview could not be drawn.");
    const tile = await screen.findByRole("radio", { name: "Essay" });
    await waitFor(() => expect(tile.querySelector("[aria-hidden]")).toHaveTextContent("Essay")); // a sketch, not a grey sheet for ever
    ["lab_report", "essay"].forEach((id) => { mock.routes[`GET /api/v1/templates/${id}/preview`] = preview(id); });
    await user.click(within(trouble).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(drawn(tile)[0]).toMatch(/^essay in/));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
