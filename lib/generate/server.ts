import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getMe, type Profile } from "@/lib/data";
import { renderFailure } from "@/lib/generate/kie";
import { PROVIDERS, VOICE_MODEL, isProvider, type Provider } from "@/lib/generate/models";
import { activeProvider, checkAt, notFound, providerConfigured } from "@/lib/generate/provider";
import type { Budget, JobRow, JobView, RefView } from "@/lib/generate/types";
import { createClient } from "@/lib/supabase/server";
import { voicesFor } from "@/lib/generate/voice";
import { isTeamRole } from "@/lib/util";

// Server-side pieces the generator's pages and routes share. Nothing in here runs in the browser.
// The shapes the browser also needs live in lib/generate/types.ts.
export type { Budget, JobRef, JobRow, JobSettings, JobView, RefView } from "@/lib/generate/types";

/** Generating needs the key of the provider in use and the server's own database key (only the server may write a clip or its cost). */
export const generatorReady = (p: Provider) => providerConfigured(p) && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
/** Checking on clips that are already rendering only needs the server's database key. A clip is checked at the provider it was sent to. */
export const canSettle = () => !!process.env.SUPABASE_SERVICE_ROLE_KEY;
/** What is missing, for the owner. Creators are only told it is not switched on yet. */
export function missingKeys(p: Provider): string[] {
  const out: string[] = [];
  if (!providerConfigured(p)) out.push(PROVIDERS.find((x) => x.key === p)?.keyName ?? "KIE_API_KEY");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) out.push("SUPABASE_SERVICE_ROLE_KEY");
  return out;
}

export const JOB_COLS =
  "id, owner_id, batch_id, model, provider, provider_task_id, mode, prompt, settings, refs, seconds, status, est_usd, cost_usd, result_urls, error, checked_at, created_at, started_at, finished_at";

export function toView(j: JobRow, thumbs: Map<string, string>): JobView {
  const final = j.status === "done" && j.cost_usd !== null;
  const provider: Provider = isProvider(j.provider) ? j.provider : "kie";
  // Kie's file address works until Kie deletes the file. Revana's addresses are short-lived, so its clips
  // are opened through our own route, which asks Revana for a fresh address each time.
  const file = provider === "revana" ? `/api/generate/file/${j.id}` : (j.result_urls?.[0] ?? null);
  return {
    id: j.id, model: j.model, mode: j.mode, prompt: j.prompt, settings: j.settings, seconds: j.seconds, provider,
    refs: (j.refs ?? []).map((r) => ({ id: r.id, role: r.role, url: thumbs.get(r.thumb ?? r.path) ?? null })),
    status: j.status,
    usd: j.status === "failed" ? 0 : Number(j.cost_usd ?? j.est_usd),
    final,
    url: j.status === "done" ? file : null,
    error: j.error,
    created_at: j.created_at, started_at: j.started_at, finished_at: j.finished_at,
    voices: [],
  };
}

/** Short-lived addresses for private pictures, keyed by their path. Missing or unreadable ones are simply absent. */
export async function signPaths(db: SupabaseClient, paths: (string | null | undefined)[], seconds = 3600): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  for (let i = 0; i < unique.length; i += 100) {
    const { data } = await db.storage.from("gen-refs").createSignedUrls(unique.slice(i, i + 100), seconds);
    for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  }
  return out;
}

export async function viewsFor(db: SupabaseClient, rows: JobRow[]): Promise<JobView[]> {
  const [thumbs, voices] = await Promise.all([
    signPaths(db, rows.flatMap((j) => (j.refs ?? []).map((r) => r.thumb ?? r.path))),
    voicesFor(db, rows.filter((j) => j.status === "done").map((j) => j.id)),
  ]);
  return rows.map((j) => ({ ...toView(j, thumbs), voices: voices.get(j.id) ?? [] }));
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;
/** Clips usually take minutes. One still rendering after this long is treated as lost. */
const GIVE_UP_MS = 2 * 60 * 60 * 1000;

/**
 * Asks the provider where a clip stands and writes the answer down. `admin` is the server's own database
 * client: only it may write a clip. Safe to call twice for the same clip: a clip is only ever closed once.
 */
export async function settle(
  admin: SupabaseClient,
  job: Pick<JobRow, "id" | "provider_task_id" | "est_usd"> & { started_at?: string | null; provider?: string | null },
): Promise<void> {
  if (!job.provider_task_id) return;
  const provider: Provider = isProvider(job.provider) ? job.provider : "kie";
  const now = new Date().toISOString();
  const close = (patch: Record<string, unknown>) =>
    admin.from("gen_jobs").update({ ...patch, finished_at: now, checked_at: now }).eq("id", job.id).eq("status", "running");
  try {
    const t = await checkAt(provider, job.provider_task_id);
    if (t.state === "success") {
      if (!t.resultUrls.length) {
        await close({ status: "failed", cost_usd: 0, credits: 0, error: "The model finished but sent no video back. Tell your manager if this was charged." });
        return;
      }
      // what the provider says it charged, in dollars. If it does not say, the estimate stands.
      const cost = t.costUsd !== null ? round4(t.costUsd) : Number(job.est_usd);
      await close({ status: "done", result_urls: t.resultUrls, credits: t.credits, cost_usd: cost, error: null });
    } else if (t.state === "fail") {
      await close({ status: "failed", cost_usd: 0, credits: t.credits ?? 0, error: renderFailure(t.failCode, t.failMsg) });
    } else if (job.started_at && Date.now() - Date.parse(job.started_at) > GIVE_UP_MS) {
      // Still not finished after two hours: stop waiting, so it does not hold a queue slot and budget room for ever.
      await close({ status: "failed", cost_usd: 0, credits: 0, error: "The model never finished this clip. If the provider shows a charge for it, tell your manager." });
    } else {
      await admin.from("gen_jobs").update({ checked_at: now }).eq("id", job.id).eq("status", "running");
    }
  } catch (e) {
    if (notFound(e)) {
      await close({ status: "failed", cost_usd: 0, credits: 0, error: "The provider has no record of this clip. Not charged." });
    } else {
      // provider unreachable or rate limiting: leave the clip running and look again later
      await admin.from("gen_jobs").update({ checked_at: now }).eq("id", job.id).eq("status", "running");
    }
  }
}

/**
 * The provider normally tells us when a clip ends (the callback route). This is the safety net for when it
 * does not: clips that have been rendering a while and have not been looked at lately are checked directly.
 * At most six per call, so a busy screen cannot hammer the provider.
 */
export async function settleStale(admin: SupabaseClient, rows: JobRow[]): Promise<boolean> {
  const now = Date.now();
  const due = rows.filter((j) =>
    j.status === "running" && j.provider_task_id
    && now - Date.parse(j.started_at ?? j.created_at) > 45000
    && (!j.checked_at || now - Date.parse(j.checked_at) > 20000)).slice(0, 6);
  if (!due.length) return false;
  await Promise.all(due.map((j) => settle(admin, j)));
  return true;
}

export type GenContext = { me: Profile; team: boolean; owner: boolean; budget: Budget | null; installed: boolean; provider: Provider };

/** Who is asking, and whether they may generate. `installed` is false until supabase/generator.sql has been run. */
export const getGenContext = cache(async (): Promise<GenContext | null> => {
  const me = await getMe();
  if (!me) return null;
  const supabase = await createClient();
  const [{ data, error }, provider] = await Promise.all([supabase.rpc("gen_my_budget"), activeProvider()]);
  const b = data as Record<string, unknown> | null;
  const budget: Budget | null = !error && b ? {
    can_use: !!b.can_use, used: Number(b.used ?? 0), cap: b.cap === null || b.cap === undefined ? null : Number(b.cap),
    left: Number(b.left ?? 0), limited_by: b.limited_by === "team" ? "team" : "cap", max_running: Number(b.max_running ?? 4),
  } : null;
  return { me, team: isTeamRole(me.role), owner: me.role === "owner", budget, installed: !error, provider };
});

export type RefRow = { id: string; path: string; thumb_path: string | null; name: string; width: number; height: number; created_at: string };

/** A creator's reference library, newest first, with addresses the screen can show. */
export async function listRefs(supabase: SupabaseClient, ownerId: string): Promise<RefView[]> {
  const { data, error } = await supabase.from("gen_refs")
    .select("id, path, thumb_path, name, width, height, created_at")
    .eq("owner_id", ownerId).is("archived_at", null).order("created_at", { ascending: false }).limit(300);
  if (error) return [];
  const rows = (data ?? []) as RefRow[];
  const urls = await signPaths(supabase, rows.map((r) => r.thumb_path ?? r.path));
  return rows.map((r) => ({ id: r.id, name: r.name, width: r.width, height: r.height, url: urls.get(r.thumb_path ?? r.path) ?? null }));
}

export async function listJobs(supabase: SupabaseClient, ownerId: string, opts: { before?: string | null; limit?: number } = {}): Promise<JobRow[]> {
  // voice changes are shown on the clip they came from, never as clips of their own
  let q = supabase.from("gen_jobs").select(JOB_COLS).eq("owner_id", ownerId).is("hidden_at", null).neq("model", VOICE_MODEL);
  if (opts.before) q = q.lt("created_at", opts.before);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(opts.limit ?? 24);
  if (error) return [];
  return (data ?? []) as unknown as JobRow[];
}
