import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "@/lib/api";
import type { components } from "@/lib/api-types";

export type Settings = components["schemas"]["AppSettings"];
type Name = keyof Settings;

export const useSettings = () =>
  useQuery({ queryKey: ["settings"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/settings")) });

/** What went wrong in words for a person: the engine's own sentence, or that it does not answer. */
export function reason(e: unknown, t: (key: string) => string): string {
  const text = e instanceof Error ? e.message : String(e ?? "");
  return !text || /failed to fetch|load failed|networkerror/i.test(text) ? t("settings:noAnswer") : text;
}

export interface Saving {
  /** Shows the new value at once and saves it. When that fails the old value comes back, with the reason. True when it is saved. */
  save: <K extends Name>(name: K, value: Settings[K], before: Settings[K], show?: (v: Settings[K]) => void) => Promise<boolean>;
  busy: boolean;
  failed: Partial<Record<Name, { text: string; again: () => void }>>;
}

/** `note` hears `false` when a change starts or fails and `true` when it is saved, so the page can say "Saved". */
export function useSaving(note: (saved: boolean) => void): Saving {
  const { t } = useTranslation(), qc = useQueryClient();
  const [failed, setFailed] = useState<Saving["failed"]>({});
  // for a setting that is being saved: its newest try, and the last value that is safe to go back to
  const tries = useRef<Partial<Record<Name, { n: number; saved: unknown }>>>({});
  const put = useMutation({
    mutationKey: ["settings"], scope: { id: "settings" }, // one after another
    mutationFn: async (patch: Partial<Settings>) => {
      const c = await api(), now = unwrap(await c.GET("/api/v1/settings")); // a save replaces all settings, so it starts from the newest ones
      return unwrap(await c.PUT("/api/v1/settings", { body: { ...now, ...patch } }));
    },
    onSuccess: (data) => {
      if (qc.isMutating({ mutationKey: ["settings"] }) === 1) qc.setQueryData(["settings"], data); // not while a newer change waits its turn
      void qc.invalidateQueries({ queryKey: ["online-status"] });
    },
  });
  const save: Saving["save"] = async (name, value, before, show = (v) => { qc.setQueryData<Settings>(["settings"], (s) => s && { ...s, [name]: v }); }) => {
    const mine = (tries.current[name] ??= { n: 0, saved: before }), n = ++mine.n;
    setFailed((f) => ({ ...f, [name]: undefined }));
    note(false);
    show(value);
    try {
      await put.mutateAsync({ [name]: value });
      mine.saved = value;
      note(true);
      return true;
    } catch (e) {
      note(false);
      if (mine.n === n) {
        const old = mine.saved as typeof before;
        show(old);
        setFailed((f) => ({ ...f, [name]: { text: t("settings:notSaved", { error: reason(e, t) }), again: () => void save(name, value, old, show) } }));
      }
      return false;
    } finally {
      if (mine.n === n) delete tries.current[name];
    }
  };
  return { save, busy: put.isPending, failed };
}
