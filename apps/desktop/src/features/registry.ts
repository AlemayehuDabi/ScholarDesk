import type { LucideIcon } from "lucide-react";
import type { RouteObject } from "react-router-dom";
import { Registry } from "@/lib/registry";
import type { Command } from "@/lib/commands";

/** A feature is a self-contained slice of the app. Dropping a folder with an `index.ts(x)` that
 *  registers a FeatureModule adds its route, sidebar entry and palette commands. */
export interface FeatureModule {
  id: string;
  order?: number;
  nav?: { to: string; labelKey: string; icon: LucideIcon; end?: boolean; /** Sidebar section; defaults to "work". */ group?: "work" | "system" };
  routes: RouteObject[];
  commands?: Command[];
}

export const FEATURES = new Registry<FeatureModule>("features");
