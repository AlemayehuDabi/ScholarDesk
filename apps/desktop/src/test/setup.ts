import "@testing-library/jest-dom/vitest";

// jsdom lacks these; cmdk and scrolling chat views need them.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
