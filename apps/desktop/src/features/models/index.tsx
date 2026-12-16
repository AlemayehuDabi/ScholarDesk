import { Cpu } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { ModelsPage } from "./ModelsPage";

FEATURES.register({
  id: "models", order: 70,
  nav: { to: "/models", labelKey: "nav.models", icon: Cpu, group: "system" },
  routes: [{ path: "models", element: <ModelsPage /> }],
});
COMMANDS.register({ id: "go.models", order: 70, labelKey: "nav.models", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/models") });
