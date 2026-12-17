import type { ReactNode } from "react";
import { GraduationCap, Languages, Lightbulb, Plus, Scissors, type LucideIcon } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import type { Dictionary } from "@/i18n/dictionary";
import { rich } from "@/i18n/rich";
import { RefineDemo, type RefineVariant } from "./refine-demo";

type Action = keyof Dictionary["demos"]["refine"]["actions"];

const ICONS: Record<Action, LucideIcon> = {
  simplify: Lightbulb,
  shorten: Scissors,
  formalize: GraduationCap,
  translate: Languages,
  expand: Plus,
};

/** `lab` is the paragraph on the landing page, `discussion` the one on the Refine page. */
export function Refine({ t, sample }: { t: Dictionary; sample: "lab" | "discussion" }) {
  const labels = t.demos.refine;
  const foreign = { foreign: (text: ReactNode) => <ins lang={labels.foreignLang}>{text}</ins> };
  const variants = Object.entries(labels[sample]).map(([action, text]): RefineVariant => {
    const id = action as Action;
    return {
      id,
      label: labels.actions[id],
      icon: <Icon as={ICONS[id]} />,
      diff: rich(text, foreign),
    };
  }) as [RefineVariant, ...RefineVariant[]];
  return (
    <RefineDemo
      variants={variants}
      labels={{
        actions: labels.label,
        accept: labels.accept,
        reject: labels.reject,
        pending: labels.pending,
        accepted: labels.accepted,
        rejected: labels.rejected,
      }}
    />
  );
}
