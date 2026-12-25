import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("lets a caller replace the app's own sizes and corners", () => {
    expect(cn("h-tool w-tool min-w-tool rounded-tool", "h-10 w-24 min-w-0 rounded-control")).toBe("h-10 w-24 min-w-0 rounded-control");
    expect(cn("h-10 rounded-full", "h-tool rounded-tool")).toBe("h-tool rounded-tool");
  });
});
