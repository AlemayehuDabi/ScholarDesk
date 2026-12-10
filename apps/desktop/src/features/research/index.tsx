import { Microscope } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { ResearchPage } from "./ResearchPage";

FEATURES.register({ id: "research", order: 60, nav: { to: "/research", labelKey: "nav.research", icon: Microscope }, routes: [{ path: "research", element: <ResearchPage /> }] });
COMMANDS.register({ id: "go.research", order: 60, labelKey: "nav.research", groupKey: "palette.groups.navigate", keywords: ["papers", "matrix", "references", "literature"], run: ({ navigate }) => navigate("/research") });
