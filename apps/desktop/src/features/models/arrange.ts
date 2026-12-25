import type { components } from "@/lib/api-types";

export type Catalog = components["schemas"]["CatalogView"];
export type Installed = components["schemas"]["InstalledModel"];
export type Engine = components["schemas"]["EngineStatus"];

/** One model as the page sees it: the file on this computer, what the catalogue says about it, or both. */
export interface Model { id: string; name: string; mine?: Installed; info?: Catalog }

/** What stands first on the page: what answers now, or the best next step. */
export type Now = { kind: "answering" | "starting" | "offer"; model: Model } | { kind: "remote" } | { kind: "stuck" } | { kind: "empty" };

/** Downloaded files and the catalogue's models need the built-in engine; Ollama's bring their own. */
export const canRun = (m: Model, engine: Engine) => engine.found || (!!m.mine && m.mine.backend !== "llama-server");

export function arrange(catalog: Catalog[], installed: Installed[], engine: Engine, startingId: string | null) {
  const mine = installed.map((m): Model => ({ id: m.id, name: m.name, mine: m, info: catalog.find((c) => c.id === m.catalog_id) }));
  const rest = catalog.filter((c) => !c.installed && !installed.some((m) => m.catalog_id === c.id)).map((c): Model => ({ id: c.id, name: c.name, info: c }));
  const find = (id: string): Model => mine.find((m) => m.id === id) ?? rest.find((m) => m.id === id) ?? { id, name: id };

  const loading = startingId ?? engine.loading, active = mine.find((m) => m.mine!.active);
  let now: Now;
  if (loading) now = { kind: "starting", model: find(loading) };
  else if (engine.model_id?.startsWith("remote:")) now = { kind: "remote" };
  else if (active) now = { kind: "answering", model: active };
  else if (engine.model_id) now = { kind: "answering", model: find(engine.model_id) };
  // without the engine nothing here can be started, so no model is put forward
  else if (!engine.found && !mine.some((m) => canRun(m, engine))) now = { kind: "stuck" };
  else {
    // one that is already here before one to download; the recommended one, then one that fits
    const able = mine.filter((m) => canRun(m, engine));
    const pick = able.find((m) => m.info?.recommended) ?? able.find((m) => m.info?.fits !== false) ?? able[0]
      ?? rest.find((m) => m.info!.recommended) ?? rest.find((m) => m.info!.fits) ?? rest[0];
    now = pick ? { kind: "offer", model: pick } : { kind: "empty" };
  }
  const top = "model" in now ? now.model.id : null;
  const others = rest.filter((m) => m.id !== top).sort((a, b) => Number(b.info!.recommended) - Number(a.info!.recommended));
  return { now, mine: mine.filter((m) => m.id !== top), fits: others.filter((m) => m.info!.fits), tight: others.filter((m) => !m.info!.fits) };
}
