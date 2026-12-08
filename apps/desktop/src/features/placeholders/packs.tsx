import { BookOpen } from "lucide-react";
import { Placeholder } from "@/components/Placeholder";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";

FEATURES.register({ id: "packs", order: 80, nav: { to: "/packs", labelKey: "nav.packs", icon: BookOpen }, routes: [{ path: "packs", element: <Placeholder titleKey="nav.packs" /> }] });
COMMANDS.register({ id: "go.packs", order: 80, labelKey: "nav.packs", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/packs") });
