import { GraduationCap } from "lucide-react";
import { Placeholder } from "@/components/Placeholder";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";

FEATURES.register({ id: "study", order: 40, nav: { to: "/study", labelKey: "nav.study", icon: GraduationCap }, routes: [{ path: "study", element: <Placeholder titleKey="nav.study" /> }] });
COMMANDS.register({ id: "go.study", order: 40, labelKey: "nav.study", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/study") });
