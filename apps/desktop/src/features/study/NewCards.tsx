import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { NumberField } from "@/components/NumberField";
import { Failed, Loading, Window } from "@/components/page";
import { Button } from "@/components/ui";
import { ChooseModel, ModelNotice, useModel } from "@/features/models/ChooseModel";
import { useMaterial } from "./quiz";
import { ScopePicker } from "./ScopePicker";

/** What new cards are made from, and how many. */
export interface Order { material: string; count: number }
export const FIRST: Order = { material: "all", count: 20 };
const MOST = 80; // what the backend takes at a time

/** New cards. What was chosen stays with the page, so the window opens again as it was left. */
export function NewCards({ order, onChange, onMake, onClose }: { order: Order; onChange: (o: Order) => void; onMake: (o: Order) => void; onClose: () => void }) {
  const { t } = useTranslation("study");
  const navigate = useNavigate(), material = useMaterial(), model = useModel(), { count } = order;
  const choose = model.none && !model.loading, ready = material.hasDocs && !model.none;
  // Enter in the number field comes before the field has put a number out of range right.
  const make = (form: HTMLFormElement) => {
    const typed = form.querySelector<HTMLInputElement>("input[type=number]")?.value;
    const next = { ...order, count: typed ? Math.min(MOST, Math.max(1, Math.round(Number(typed)) || 1)) : count };
    onChange(next);
    onMake(next);
  };
  return (
    <Window title={t("flashcards.newTitle")} onClose={onClose} width="min(480px,100%)" foot={<>
      <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
      {material.bare ? <Button onClick={() => navigate("/library")}>{t("scope.openLibrary")}</Button>
        : choose ? <span className="[&_button]:h-8 [&_button]:px-3.5 [&_button]:text-sm"><ChooseModel model={model} /></span>
        : <Button type="submit" form="new-cards" disabled={!ready}>{t("flashcards.make", { count })}</Button>}
    </>}>
      {material.failed ? <Failed onRetry={material.retry} />
        : material.bare ? <p className="text-[0.875rem] leading-[1.3125rem]">{t(material.busy ? "scope.busy" : "scope.none")}</p>
        : !material.loaded ? <Loading label={t("quiz.loading")} rows={2} />
        : (
          <form id="new-cards" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) make(e.currentTarget); }}>
            <ScopePicker value={order.material} onChange={(v) => onChange({ ...order, material: v })} options={material} />
            <label className="grid justify-items-start gap-1.5">
              <span className="text-[0.8125rem] font-medium leading-[1.125rem] text-text-2">{t("flashcards.count")}</span>
              <span className="flex items-center gap-3">
                <NumberField label={t("flashcards.count")} value={count} onChange={(n) => onChange({ ...order, count: n })} min={1} max={MOST} className="h-9 w-24 rounded-control border-border-strong px-3 py-0 text-[0.875rem]" />
                <span className="text-[0.78125rem] leading-[1.125rem] text-muted">{t("flashcards.most", { count: MOST })}</span>
              </span>
            </label>
            <ModelNotice model={model} text={t("flashcards.noModel")} />
          </form>
        )}
    </Window>
  );
}
