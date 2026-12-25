import { Settings } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { SettingsPage } from "./SettingsPage";

FEATURES.register({ id: "settings", order: 90, nav: { to: "/settings", labelKey: "nav.settings", icon: Settings, group: "system" }, routes: [{ path: "settings/:section?", element: <SettingsPage /> }] });
COMMANDS.register({ id: "go.settings", order: 90, labelKey: "nav.settings", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/settings") });
