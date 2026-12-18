import { render } from "@testing-library/react";
import { rich } from "./rich";

const html = (node: React.ReactNode) => render(<p>{node}</p>).container.innerHTML;

it("returns plain text unchanged", () => {
  expect(rich("Read the page.")).toBe("Read the page.");
});

it("turns tags into elements, including nested ones", () => {
  expect(html(rich("a <del>b <i>c</i></del><ins>d</ins>."))).toBe(
    "<p>a <del>b <i>c</i></del><ins>d</ins>.</p>",
  );
});

it("uses the renderers it is given", () => {
  expect(html(rich("See <link>this</link>", { link: (text) => <a href="#x">{text}</a> }))).toBe(
    '<p>See <a href="#x">this</a></p>',
  );
});

it("refuses a tag it doesn't know", () => {
  expect(() => rich("<blink>no</blink>")).toThrow("Unknown tag <blink>");
});
