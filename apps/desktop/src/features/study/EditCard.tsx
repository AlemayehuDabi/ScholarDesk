import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "@/components/fields";
import { Failed, Window } from "@/components/page";
import { Button } from "@/components/ui";
import { api, unwrap } from "@/lib/api";
import type { DueCard } from "./hooks";

const area = "block font-serif w-full resize-y rounded-control border border-border-strong bg-surface px-3 py-2 text-[1.0625rem] leading-[1.55] [field-sizing:content] max-h-[36vh]";

/** Both sides of a card, to correct them. When it is next due does not change. */
export function EditCard({ card, onSaved, onClose }: { card: DueCard; onSaved: (text: { front: string; back: string }) => void; onClose: () => void }) {
  const { t } = useTranslation("study");
  const [text, setText] = useState({ front: card.front, back: card.back });
  const [state, setState] = useState<"open" | "saving" | "failed">("open");
  const clean = { front: text.front.trim(), back: text.back.trim() };
  const save = async () => {
    setState("saving");
    try { unwrap(await (await api()).PUT("/api/v1/cards/{card_id}", { params: { path: { card_id: card.id } }, body: clean })); onSaved(clean); } catch { setState("failed"); }
  };
  return (
    <Window title={t("review.edit")} onClose={onClose} className="space-y-4" foot={<>
      <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
      <Button disabled={!clean.front || !clean.back || state === "saving"} onClick={() => void save()}>{t("common:actions.save")}</Button>
    </>}>
      {([["front", "question", 2000, 2], ["back", "answer", 4000, 3]] as const).map(([side, name, most, rows]) => (
        <Field key={side} label={t(`review.${name}`)} error={!clean[side] && t(`review.${name}Missing`)}>
          {(ids) => <textarea {...ids} dir="auto" rows={rows} maxLength={most} value={text[side]} onChange={(e) => setText({ ...text, [side]: e.target.value })} className={area} />}
        </Field>
      ))}
      {state === "failed" && <Failed onRetry={() => void save()}>{t("review.editFailed")}</Failed>}
    </Window>
  );
}
