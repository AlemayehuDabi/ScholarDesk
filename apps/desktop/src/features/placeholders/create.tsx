import { Sparkles } from "lucide-react";
import { Placeholder } from "@/components/Placeholder";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";

FEATURES.register({ id: "create", order: 30, nav: { to: "/create", labelKey: "nav.create", icon: Sparkles }, routes: [{ path: "create", element: <Placeholder titleKey="nav.create" /> }] });
COMMANDS.register({ id: "go.create", order: 30, labelKey: "nav.create", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/create") });
