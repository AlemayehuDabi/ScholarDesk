import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api";

export interface Student { id: string; name: string; ip: string; requests: number; inflight: number; idleSeconds: number }
export interface HostStatus { running: boolean; name: string; code: string; port: number; addresses: string[]; model: string; concurrency: number; active: number; waiting: number; served: number; students: Student[] }
export interface ClientStatus { saved: boolean; connected: boolean; url?: string; name?: string; hostName?: string; model?: string }
export interface ClassroomStatus { host: HostStatus; client: ClientStatus }
export interface FoundHost { name: string; host: string; port: number; model: string }

/** Polls while this computer is hosting so the teacher sees students and the queue move. */
export const useClassroom = () =>
  useQuery({
    queryKey: ["classroom"],
    queryFn: async () => unwrap(await (await api()).GET("/api/v1/classroom/status")) as unknown as ClassroomStatus,
    refetchInterval: (q) => ((q.state.data as ClassroomStatus | undefined)?.host.running ? 2000 : false),
  });
