import { BookOpen } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { PacksPage } from "./PacksPage";

FEATURES.register({ id: "packs", order: 80, nav: { to: "/packs", labelKey: "nav.packs", icon: BookOpen, group: "system" }, routes: [{ path: "packs", element: <PacksPage /> }] });
COMMANDS.register({ id: "go.packs", order: 80, labelKey: "nav.packs", groupKey: "palette.groups.navigate", keywords: ["wikipedia", "offline", "kiwix", "zim"], run: ({ navigate }) => navigate("/packs") });
