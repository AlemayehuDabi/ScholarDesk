import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

export const useHardware = () =>
  useQuery({ queryKey: ["hardware"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/system/hardware")), staleTime: 30_000 });

export const useCatalog = () =>
  useQuery({ queryKey: ["models", "catalog"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/models/catalog")) });

export const useInstalled = () =>
  useQuery({ queryKey: ["models", "installed"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/models/installed")) });

export const useEngine = () =>
  useQuery({ queryKey: ["models", "engine"], queryFn: async () => unwrap(await (await api()).GET("/api/v1/models/engine")), /* a loading model is ready within seconds */ refetchInterval: (q) => (q.state.data?.loading ? 1500 : 8000) });

export function useRefreshModels() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["models"] });
}

export async function startJob(path: "/api/v1/models/download" | "/api/v1/models/activate", id: string): Promise<string> {
  const res = await (await api()).POST(path, { body: { id } });
  return unwrap(res).jobId;
}

export async function startImport(path: string, name?: string): Promise<string> {
  const res = await (await api()).POST("/api/v1/models/import", { body: { path, name: name ?? null } });
  return unwrap(res).jobId;
}
