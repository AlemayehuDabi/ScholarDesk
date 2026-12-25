import { useEffect, useState } from "react";

/** Whole seconds since a moment. Renders again every second while it is on screen. */
export function useSeconds(since: number): number {
  const [, tick] = useState(0);
  useEffect(() => { const id = window.setInterval(() => tick((x) => x + 1), 1000); return () => window.clearInterval(id); }, []);
  return Math.max(0, Math.round((Date.now() - since) / 1000));
}
