import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { api, unwrap } from "@/lib/api";

export interface CatalogPack { id: string; title: string; language: string; language_name: string; description: string; size_bytes: number; installed: boolean; fits: boolean; license: string; license_url?: string }
export interface InstalledPack { id: string; filename: string; title: string; language?: string; articles?: number; sizeBytes: number; broken: boolean }

export const useCatalog = () =>
  useQuery({ queryKey: ["packs-catalog"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/catalog")) as unknown as CatalogPack[] });
export const useInstalled = () =>
  useQuery({ queryKey: ["packs-installed"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/packs/installed")) as unknown as InstalledPack[] });
export function useRefreshPacks() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ["packs-catalog"] }), qc.invalidateQueries({ queryKey: ["packs-installed"] })]);
}

/* The catalogue names its packs in English; ours say the same in every language, and its own words stand in for new ones. */
const subject = (id: string) => /^wikipedia-[a-z]+-([a-z]+)$/.exec(id)?.[1];
export const packName = (p: { id: string; title: string }, t: TFunction) => (subject(p.id) ? t(`packs:subject.${subject(p.id)}`, { defaultValue: p.title }) : p.title);
export const packAbout = (p: CatalogPack, t: TFunction) => (subject(p.id) ? t(`packs:subjectNote.${subject(p.id)}`, { defaultValue: p.description }) : p.description);
