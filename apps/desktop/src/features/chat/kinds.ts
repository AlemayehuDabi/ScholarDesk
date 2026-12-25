import { BookOpenText, Lightbulb, MessageCircle, type LucideIcon } from "lucide-react";

export type Kind = "free" | "qa" | "tutor";
export interface KindInfo { id: Kind; name: string; what: string; hint: string; icon: LucideIcon; examples: readonly string[] }

/** The three ways to chat. Everything but the icon is a key of the `chat` texts: the name, what it does, what the
 *  empty message box says, and questions to start with. */
export const KINDS: readonly KindInfo[] = [
  { id: "free", name: "modeFree", what: "modeFreeDesc", hint: "placeholder", icon: MessageCircle, examples: ["example1", "example2", "example3"] },
  { id: "qa", name: "modeDocs", what: "modeDocsDesc", hint: "placeholderDocs", icon: BookOpenText, examples: ["qaExample1", "qaExample2", "qaExample3"] },
  { id: "tutor", name: "modeTutor", what: "modeTutorDesc", hint: "placeholderTutor", icon: Lightbulb, examples: ["tutorExample1", "tutorExample2", "tutorExample3"] },
];
export const kindOf = (id: string | null | undefined): KindInfo => KINDS.find((k) => k.id === id) ?? KINDS[0]!;
