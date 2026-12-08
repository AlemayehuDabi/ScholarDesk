import { Library } from "lucide-react";
import { Placeholder } from "@/components/Placeholder";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";

FEATURES.register({ id: "library", order: 50, nav: { to: "/library", labelKey: "nav.library", icon: Library }, routes: [{ path: "library", element: <Placeholder titleKey="nav.library" /> }] });
COMMANDS.register({ id: "go.library", order: 50, labelKey: "nav.library", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/library") });
