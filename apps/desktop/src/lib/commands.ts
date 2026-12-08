import { Registry } from "./registry";

export interface CommandContext {
  navigate: (to: string) => void;
  t: (key: string) => string;
}

export interface Command {
  id: string;
  order?: number;
  labelKey: string;
  groupKey: string;
  keywords?: string[];
  shortcut?: string;
  run: (ctx: CommandContext) => void | Promise<void>;
}

/** Everything in the command palette (Ctrl/Cmd+K). Every action is reachable from here. */
export const COMMANDS = new Registry<Command>("commands");
