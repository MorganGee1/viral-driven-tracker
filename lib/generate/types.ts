import type { Aspect, Mode, Provider, Resolution } from "@/lib/generate/models";

// Shapes shared by the generator's server code and its screens. Types only: nothing here runs.

export type Budget = {
  can_use: boolean; used: number; cap: number | null; left: number; limited_by: "cap" | "team"; max_running: number;
};

export type JobRef = { id: string; path: string; thumb: string | null; role: "ref" | "first" | "last" };
export type JobSettings = { duration: number; resolution: Resolution; aspect: Aspect; audio: boolean };
export type JobRow = {
  id: string; owner_id: string; batch_id: string | null; model: string; provider: Provider; provider_task_id: string | null; mode: Mode;
  prompt: string; settings: JobSettings; refs: JobRef[]; seconds: number; status: "queued" | "running" | "done" | "failed";
  est_usd: number | string; cost_usd: number | string | null; result_urls: string[]; error: string | null;
  checked_at: string | null; created_at: string; started_at: string | null; finished_at: string | null;
};
/** A clip as the screen gets it: no provider ids, and pictures as addresses it can show. */
export type JobView = {
  id: string; model: string; mode: Mode; prompt: string; settings: JobSettings; seconds: number;
  /** Who rendered it. Decides how long the file is kept. */
  provider: Provider;
  refs: { id: string; role: JobRef["role"]; url: string | null }[];
  status: JobRow["status"]; usd: number; final: boolean; url: string | null; error: string | null;
  created_at: string; started_at: string | null; finished_at: string | null;
};

/** A picture in a creator's library, with an address the screen can show. */
export type RefView = { id: string; name: string; width: number; height: number; url: string | null };
