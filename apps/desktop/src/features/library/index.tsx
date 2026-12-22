import { Library } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { useRecentSources } from "./hooks";
import { LibraryPage } from "./LibraryPage";

FEATURES.register({ id: "library", order: 50, nav: { to: "/library", labelKey: "nav.library", icon: Library, alsoActive: ["/reader"], useRecent: useRecentSources }, routes: [{ path: "library", element: <LibraryPage /> }] });
COMMANDS.register({ id: "go.library", order: 50, labelKey: "nav.library", groupKey: "palette.groups.navigate", keywords: ["documents", "pdf", "upload"], run: ({ navigate }) => navigate("/library") });
