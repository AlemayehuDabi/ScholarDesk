import type { LucideIcon } from "lucide-react";
import type { RouteObject } from "react-router-dom";
import { Registry } from "@/lib/registry";
import type { Command } from "@/lib/commands";

/** A feature is a self-contained slice of the app. Dropping a folder with an `index.ts(x)` that
 *  registers a FeatureModule adds its route, sidebar entry and palette commands. */
/** One piece of recent work shown under a sidebar tab. `thumb` draws a tiny slide or page in front of the title. */
export interface RecentItem { id: string; title: string; to: string; thumb?: "slide" | "page" | "quiz" | "deck"; /** What it is, in words, where two things can have the same name. */ hint?: string }

export interface FeatureModule {
  id: string;
  order?: number;
  nav?: {
    to: string; labelKey: string; icon: LucideIcon; end?: boolean;
    /** Sidebar section; defaults to "work". */
    group?: "work" | "system";
    /** Other paths that belong to this tab (it shows as current there too), e.g. the reader for the library. */
    alsoActive?: string[];
    /** A hook returning this tab's recent work, newest first. While the tab is current the sidebar lists it under the tab. */
    useRecent?: () => RecentItem[];
  };
  routes: RouteObject[];
  commands?: Command[];
}

export const FEATURES = new Registry<FeatureModule>("features");
