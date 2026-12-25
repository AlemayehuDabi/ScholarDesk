import { MessageSquare } from "lucide-react";
import { COMMANDS } from "@/lib/commands";
import { FEATURES } from "../registry";
import { ChatPage } from "./ChatPage";
import { useRecentChats } from "./hooks";

FEATURES.register({
  id: "chat", order: 20,
  nav: { to: "/chat", labelKey: "nav.chat", icon: MessageSquare, useRecent: useRecentChats },
  routes: [{ path: "chat", element: <ChatPage /> }, { path: "chat/:chatId", element: <ChatPage /> }],
});
COMMANDS.register({ id: "go.chat", order: 20, labelKey: "nav.chat", groupKey: "palette.groups.navigate", run: ({ navigate }) => navigate("/chat") });
COMMANDS.register({ id: "chat.new", order: 21, labelKey: "palette.newChat", groupKey: "palette.groups.chat", keywords: ["conversation"], shortcut: "Ctrl+Shift+N", run: ({ navigate }) => navigate("/chat") });
