import type { Editor } from "@tiptap/core";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";

const QUICK = ["shorten", "expand", "formalize", "fix_grammar"] as const;

/** The floating AI toolbar that appears above selected text (PRODUCT 4.2). It only starts a refine; the
 *  result is reviewed in the panel. Positioned from the selection's screen coordinates. */
export function SelectionToolbar({ editor, disabled, onQuick, onAsk }: {
  editor: Editor | null;
  disabled: boolean;
  onQuick: (action: string) => void;
  onAsk: () => void;
}) {
  const { t } = useTranslation("create");
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const { from, to, empty } = editor.state.selection;
      if (empty || !editor.isFocused) { setPos(null); return; }
      try {
        const a = editor.view.coordsAtPos(from);
        setPos({ top: Math.max(8, a.top - 44), left: Math.max(8, a.left) });
      } catch { setPos({ top: 8, left: 8 }); } // no layout (tests): still offer the toolbar
      void to;
    };
    editor.on("selectionUpdate", update);
    editor.on("blur", () => setTimeout(() => { if (!editor.isFocused) setPos(null); }, 150));
    editor.on("focus", update);
    return () => { editor.off("selectionUpdate", update); editor.off("focus", update); };
  }, [editor]);
  if (!pos || disabled) return null;
  return (
    <div role="toolbar" aria-label={t("refine.toolbar")} style={{ position: "fixed", top: pos.top, left: pos.left }} onMouseDown={(e) => e.preventDefault()}
      className="sd-rise z-40 flex items-center gap-0.5 rounded-xl bg-surface p-1 shadow-float">
      <Button size="sm" variant="ghost" className="bg-brass-wash text-brass-ink hover:bg-brass-wash hover:text-brass-ink" onClick={onAsk}><Sparkles className="size-3.5" aria-hidden />{t("refine.ask")}</Button>
      {QUICK.map((k) => <Button key={k} size="sm" variant="ghost" onClick={() => onQuick(k)}>{t(`refine.actions.${k}`)}</Button>)}
    </div>
  );
}
