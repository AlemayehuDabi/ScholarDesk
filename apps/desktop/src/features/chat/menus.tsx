import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, Library } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { KINDS, type Kind, type KindInfo } from "./kinds";
import type { Reads, useReads } from "./scope";

/* The two menus of the message box. The shared `ToolMenu` has one line for each choice; these need a second line, groups
   and a tick that keeps the menu open. */

const trigger = "inline-flex h-tool min-w-0 items-center gap-1.5 rounded-tool px-2 text-[0.8125rem] text-text-2 transition-colors hover:bg-fill hover:text-text data-[state=open]:bg-fill [&_svg]:size-4 [&_svg]:shrink-0";
const item = "flex cursor-default select-none items-start gap-2.5 rounded-tool px-2.5 py-1.5 text-[0.84375rem] leading-[1.1875rem] text-text-2 focus-visible:!-outline-offset-2 data-[highlighted]:bg-fill data-[highlighted]:text-text data-[state=checked]:text-text [&_svg]:mt-[1.5px] [&_svg]:size-4 [&_svg]:shrink-0";
const small = "px-2.5 text-[0.78125rem] leading-[1.125rem] text-muted";

function Menu({ label, face, width, children }: { label?: string; face: ReactNode; width: string; children: ReactNode }) {
  return (
    <Dropdown.Root modal={false} dir={document.documentElement.dir === "rtl" ? "rtl" : "ltr"}>
      <Dropdown.Trigger aria-label={label} title={label} className={trigger}>{face}<ChevronDown aria-hidden className="!size-3.5 text-muted" /></Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="start" sideOffset={6} collisionPadding={8} className={cn("sd-menu z-50 flex max-h-[min(400px,var(--radix-dropdown-menu-content-available-height))] max-w-[calc(100vw-16px)] flex-col rounded-[10px] bg-surface p-1 shadow-float", width)}>{children}</Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
const Tick = () => <Dropdown.ItemIndicator className="ms-auto shrink-0"><Check aria-hidden className="text-brass" /></Dropdown.ItemIndicator>;

/** What kind of chat this is, and what the others do. The kind belongs to the chat, so another one starts a new chat. */
export function KindMenu({ kind, onPick }: { kind: KindInfo; onPick: (kind: Kind) => void }) {
  const { t } = useTranslation("chat");
  return (
    <Menu width="w-[330px]" face={<><kind.icon aria-hidden /><span className="truncate">{t(kind.name)}</span></>}>
      <Dropdown.RadioGroup value={kind.id} onValueChange={(k) => { if (k !== kind.id) onPick(k as Kind); }} aria-label={t("chatMode")}>
        {KINDS.map((k) => (
          <Dropdown.RadioItem key={k.id} value={k.id} textValue={t(k.name)} className={item}>
            <k.icon aria-hidden /><span className="min-w-0"><span className="block font-medium">{t(k.name)}</span><span className="block text-[0.78125rem] leading-[1.125rem] text-muted">{t(k.what)}</span></span><Tick />
          </Dropdown.RadioItem>
        ))}
      </Dropdown.RadioGroup>
      <Dropdown.Separator className="mx-1 my-1 h-px shrink-0 bg-border" />
      <p className={cn(small, "pb-1.5 pt-0.5")}>{t("kindFixed")}</p>
    </Menu>
  );
}

/** What a new chat may read: everything, the knowledge packs, a collection or one document. */
export function ReadsMenu({ value, of, onChange }: { value: Reads; of: ReturnType<typeof useReads>; onChange: (reads: Reads) => void }) {
  const { t } = useTranslation("chat");
  const choice = (from: string, name: string) => (
    <Dropdown.RadioItem key={from} value={from} title={name} className={item}><span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]"><bdi>{name}</bdi></span><Tick /></Dropdown.RadioItem>
  );
  const group = (title: string, rows: ReactNode[]) => rows.length > 0 && <Dropdown.Group><Dropdown.Label className={cn(small, "pb-0.5 pt-2")}>{title}</Dropdown.Label>{rows}</Dropdown.Group>;
  return (
    <Menu width="w-[320px]" label={t("scopeMenu", { scope: of.name })} face={<><Library aria-hidden /><span className="truncate"><bdi>{of.name}</bdi></span></>}>
      <Dropdown.RadioGroup value={value.from} onValueChange={(from) => onChange({ ...value, from })} aria-label={t("scope")} className="min-h-0 flex-1 overflow-y-auto">
        {choice("all", t("scopeAll"))}
        {of.hasPacks && choice("packs", t("scopePacks"))}
        {group(t("collections"), of.collections.map((c) => choice(`col:${c.id}`, c.name)))}
        {group(t("documents"), of.docs.map((d) => choice(`doc:${d.id}`, d.title)))}
      </Dropdown.RadioGroup>
      {of.hasPacks && value.from !== "packs" && <>
        <Dropdown.Separator className="mx-1 my-1 h-px shrink-0 bg-border" />
        {/* a tick, not a choice: the menu stays open */}
        <Dropdown.CheckboxItem checked={value.packs} onCheckedChange={(packs) => onChange({ ...value, packs })} onSelect={(e) => e.preventDefault()} className={cn(item, "shrink-0")}>{t("alsoPacks")}<Tick /></Dropdown.CheckboxItem>
      </>}
    </Menu>
  );
}
