import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { newId, type Section, type SlideLayout } from "@/lib/document";

const LAYOUTS: SlideLayout[] = ["title", "title_bullets", "two_column", "image_text", "chart", "quote", "section_header", "table"];
const field = "rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-sm disabled:opacity-60";

/** The plan before writing: rename, reorder, add or remove parts. Edits flow through the normal autosave path. */
export function OutlineEditor({ sections, slides, editable, onChange }: {
  sections: Section[];
  slides: boolean;
  editable: boolean;
  onChange: (next: Section[]) => void;
}) {
  const { t } = useTranslation("create");
  const patch = (id: string, p: Partial<Section>) => onChange(sections.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  const add = () => onChange([...sections, { id: newId(), title: "", level: 1, layout: slides ? "title_bullets" : null, blocks: [], notes: null, status: "outline", intent: "" }]);
  return (
    <div className="space-y-3">
      {sections.length === 0 && <p className="rounded-xl border border-dashed border-border-strong px-4 py-6 text-center text-sm text-muted">{t("outline.empty")}</p>}
      <ol className="space-y-2.5">
        {sections.map((s, i) => (
          <li key={s.id} className="rounded-xl border border-border bg-surface p-3.5 shadow-raised">
            <div className="flex flex-wrap items-start gap-2">
              <span className="mt-1.5 w-6 text-sm tabular-nums text-muted">{i + 1}.</span>
              <div className="min-w-48 flex-1 space-y-2">
                <input aria-label={t("outline.sectionTitle")} placeholder={t("outline.sectionTitle")} disabled={!editable} value={s.title} onChange={(e) => patch(s.id, { title: e.target.value })} className={`${field} title-serif w-full text-[1.05rem]`} />
                <input aria-label={t("outline.intent")} placeholder={t("outline.intent")} disabled={!editable} value={s.intent} onChange={(e) => patch(s.id, { intent: e.target.value })} className={`${field} w-full text-muted`} />
              </div>
              {slides ? (
                <select aria-label={t("editor.layout")} disabled={!editable} value={s.layout ?? "title_bullets"} onChange={(e) => patch(s.id, { layout: e.target.value as SlideLayout })} className={field}>
                  {LAYOUTS.map((l) => <option key={l} value={l}>{t(`layouts.${l}`)}</option>)}
                </select>
              ) : (
                <select aria-label={t("outline.level")} disabled={!editable} value={s.level} onChange={(e) => patch(s.id, { level: Number(e.target.value) as 1 | 2 | 3 })} className={field}>
                  {[1, 2, 3].map((l) => <option key={l} value={l}>{`H${l}`}</option>)}
                </select>
              )}
              <div className="flex">
                <Button size="icon" variant="ghost" aria-label={`${t("outline.moveUp")}: ${s.title || i + 1}`} disabled={!editable || i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`${t("outline.moveDown")}: ${s.title || i + 1}`} disabled={!editable || i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`${t("outline.remove")}: ${s.title || i + 1}`} disabled={!editable} onClick={() => onChange(sections.filter((x) => x.id !== s.id))}><Trash2 className="size-4" /></Button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <Button variant="secondary" size="sm" disabled={!editable} onClick={add}><Plus className="size-4" aria-hidden />{slides ? t("outline.addSlide") : t("outline.add")}</Button>
    </div>
  );
}
