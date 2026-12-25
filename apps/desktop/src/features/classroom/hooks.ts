import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

export interface Student { id: string; name: string; ip: string; requests: number; inflight: number; idleSeconds: number }
export interface HostStatus { running: boolean; name: string; code: string; port: number; addresses: string[]; model: string; concurrency: number; active: number; waiting: number; served: number; students: Student[] }
export interface ClientStatus { saved: boolean; connected: boolean; url?: string; name?: string; hostName?: string; model?: string }
export interface ClassroomStatus { host: HostStatus; client: ClientStatus }
export interface FoundHost { name: string; host: string; port: number; model: string }

/** Polls while this computer is hosting so the teacher sees students and the queue move. A class needs no internet. */
export const useClassroom = (enabled = true) =>
  useQuery({
    queryKey: ["classroom"], enabled,
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/classroom/status")) as unknown as ClassroomStatus,
    refetchInterval: (q) => ((q.state.data as ClassroomStatus | undefined)?.host.running ? 2000 : false),
  });

export const PORT = 8766;
/** A teacher's address as their screen shows it, "192.168.1.20:8766". The port may be left out, and people paste web addresses. */
export function parseAddress(text: string): { host: string; port: number } {
  const bare = text.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, ""), m = /^([^:]+):(\d{1,5})$/.exec(bare);
  return m ? { host: m[1]!, port: Number(m[2]) } : { host: bare, port: PORT };
}
/** The same address, as short as it can be: people read it aloud and type it. */
export const showAddress = (host: string, port: number): string => (port === PORT ? host : `${host}:${port}`);
