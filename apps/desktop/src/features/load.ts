/** Import every feature folder's index so it registers itself (Vite resolves this at build time).
 *  Kept apart from registry.ts: features import the registry, so the registry cannot import them. */
export function loadFeatures(): void {
  import.meta.glob("./*/index.{ts,tsx}", { eager: true });
}
