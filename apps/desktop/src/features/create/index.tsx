import { Sparkles } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { CreatePage } from "./CreatePage";
import { EditorPage } from "./EditorPage";
import { useRecentDocuments } from "./hooks";
import { NewWorkspace } from "./NewWorkspace";

FEATURES.register({
  id: "create", order: 30,
  nav: { to: "/create", labelKey: "nav.create", icon: Sparkles, useRecent: useRecentDocuments },
  routes: [{ path: "create", element: <CreatePage /> }, { path: "create/new/:kind", element: <NewWorkspace /> }, { path: "create/:docId", element: <EditorPage /> }],
});
COMMANDS.register({ id: "go.create", order: 30, labelKey: "nav.create", groupKey: "palette.groups.navigate", keywords: ["write", "document", "slides", "presentation"], run: ({ navigate }) => navigate("/create") });
