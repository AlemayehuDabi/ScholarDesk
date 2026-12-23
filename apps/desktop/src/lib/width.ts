import { useSyncExternalStore } from "react";

const watch = (cb: () => void) => { window.addEventListener("resize", cb); return () => window.removeEventListener("resize", cb); };
/** The window's width, for screens that change their arrangement (not only their sizes) when space is tight. */
export const useWidth = () => useSyncExternalStore(watch, () => window.innerWidth);
