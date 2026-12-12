/** Tiny typed registry (mirrors backend/scholardesk/registry.py). Features, commands and other
 *  extension points register themselves, so adding one never means editing core UI code. */
export interface Registrable {
  id: string;
  order?: number;
}

export class Registry<T extends Registrable> {
  private items = new Map<string, T>();
  private listeners = new Set<() => void>();
  private snapshot: T[] = [];

  constructor(readonly name: string) {}

  register(item: T, opts: { replace?: boolean } = {}): T {
    if (this.items.has(item.id) && !opts.replace) {
      throw new Error(`${this.name}: "${item.id}" is already registered`);
    }
    this.items.set(item.id, item);
    this.refresh();
    return item;
  }

  unregister(id: string): void {
    this.items.delete(id);
    this.refresh();
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  /** Stable, sorted by `order` then id. The array identity only changes when contents change
   *  (safe for useSyncExternalStore). */
  all = (): T[] => this.snapshot;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private refresh(): void {
    this.snapshot = [...this.items.values()].sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100) || a.id.localeCompare(b.id),
    );
    this.listeners.forEach((l) => l());
  }
}
