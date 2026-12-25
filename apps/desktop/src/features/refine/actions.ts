import { Feather, FoldVertical, GraduationCap, Lightbulb, UnfoldVertical, WholeWord, type LucideIcon } from "lucide-react";

/** The pictures of the quick actions, the same wherever they are offered. */
export const ACTION_ICONS: Record<string, LucideIcon> = { shorten: FoldVertical, expand: UnfoldVertical, simplify: Feather, formalize: GraduationCap, add_example: Lightbulb, fix_grammar: WholeWord };
