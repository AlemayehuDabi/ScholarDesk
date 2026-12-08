import { Home } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { HomePage } from "./HomePage";

FEATURES.register({ id: "home", order: 0, nav: { to: "/", labelKey: "nav.home", icon: Home, end: true }, routes: [{ index: true, element: <HomePage /> }] });
COMMANDS.register({ id: "go.home", order: 0, labelKey: "nav.home", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/") });
