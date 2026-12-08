import { Microscope } from "lucide-react";
import { Placeholder } from "@/components/Placeholder";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";

FEATURES.register({ id: "research", order: 60, nav: { to: "/research", labelKey: "nav.research", icon: Microscope }, routes: [{ path: "research", element: <Placeholder titleKey="nav.research" /> }] });
COMMANDS.register({ id: "go.research", order: 60, labelKey: "nav.research", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/research") });
