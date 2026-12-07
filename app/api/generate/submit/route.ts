import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { ClipRequest } from "@/lib/generate/kie";
import {
  MAX_BATCH, estimateUsd, getModel, refProblem, usd,
  type Aspect, type Mode, type Provider, type Resolution,
} from "@/lib/generate/models";
import { buildFor, sendFailureText, sendOrMove, stopsBatch } from "@/lib/generate/provider";
import { JOB_COLS, generatorReady, getGenContext, viewsFor, type JobRef, type JobRow } from "@/lib/generate/server";
import { SITE } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * A creator presses Generate. In order:
 *   1. who are they, and has the team switched them on
 *   2. is the request something the chosen model accepts
 *   3. do the pictures belong to them
 *   4. for each clip in the batch: book it against their cap (refused here if it would go over), then send it
 *      to the provider in use. If that provider says its balance has run out and the other provider's key is
 *      set, the generator moves over to the other one, for this clip and every clip after it.
 * A clip that is refused or fails to send costs nothing and says why.
 */

const bad = (status: number, error: string) => NextResponse.json({ error }, { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A browser only sends this from our own pages. Anything posted from another site is turned away. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try { return new URL(origin).host.toLowerCase() === host.toLowerCase(); } catch { return false; }
}

type Reserve = { ok: boolean; id?: string; reason?: string; left?: number; cap?: number; max?: number };

function refusal(r: Reserve, est: number): string {
  switch (r.reason) {
    case "no_access": return "You do not have access to the generator. Ask your manager for an invite.";
    case "cap": return `This clip is about ${usd(est)} and you have ${usd(Number(r.left ?? 0))} left this month. Make it shorter or lower the resolution, or ask your manager to raise your cap.`;
    case "ceiling": return "The team's generation budget for this month is used up. Tell your manager.";
    case "busy": return `You already have ${r.max ?? 4} clips in the queue. Wait for one to finish.`;
    default: return "Could not book this clip. Try again.";
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return bad(403, "This request did not come from the generator.");
  const ctx = await getGenContext();
  if (!ctx) return bad(401, "You are signed out. Sign in again.");
  if (!ctx.installed || !ctx.budget) return bad(503, "The generator is not set up yet.");
  if (!ctx.budget.can_use) return bad(403, "You do not have access to the generator. Ask your manager for an invite.");
  let provider: Provider = ctx.provider;
  if (!generatorReady(provider)) return bad(503, "Generating is not switched on yet. Tell your manager.");

  let body: Record<string, unknown>;
  try { body = (await request.json()) as Record<string, unknown>; } catch { return bad(400, "That request could not be read."); }

  const spec = getModel(String(body.model ?? ""));
  if (!spec) return bad(400, "Pick a model.");
  const mode = String(body.mode ?? "") as Mode;
  if (!["text", "reference", "frames"].includes(mode)) return bad(400, "Pick how to use your images.");
  const prompt = String(body.prompt ?? "").trim();
  if (!prompt) return bad(400, "Write a prompt first.");
  if (prompt.length > spec.promptMax) return bad(400, `That prompt is too long for ${spec.name} (${spec.promptMax.toLocaleString("en-US")} characters at most).`);

  const duration = Number(body.duration);
  if (!Number.isInteger(duration) || duration < spec.duration.min || duration > spec.duration.max) {
    return bad(400, `${spec.name} makes clips from ${spec.duration.min} to ${spec.duration.max} seconds.`);
  }
  const resolution = String(body.resolution ?? "") as Resolution;
  const priced = estimateUsd(spec, resolution, duration, provider, mode);
  if (priced === null) return bad(400, `${spec.name} does not offer ${resolution || "that resolution"}.`);
  let est: number = priced;
  const aspect = (mode === "frames" ? spec.aspects[0] : String(body.aspect ?? "")) as Aspect;
  if (!spec.aspects.includes(aspect)) return bad(400, `${spec.name} does not offer that shape.`);
  const audio = body.audio !== false;
  const count = Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(body.count)) || 1));

  // ---- pictures: must be the creator's own, in the order the prompt names them ----
  const refIds = Array.isArray(body.refs) ? body.refs.map(String) : [];
  const first = body.firstFrame ? String(body.firstFrame) : "";
  const last = body.lastFrame ? String(body.lastFrame) : "";
  let wanted: { id: string; role: JobRef["role"] }[] = [];
  if (mode === "reference") {
    if (!refIds.length) return bad(400, "Add at least one reference image, or switch to no images.");
    if (refIds.length > spec.maxRefs) return bad(400, `${spec.name} takes ${spec.maxRefs} reference images at most.`);
    if (new Set(refIds).size !== refIds.length) return bad(400, "The same image is attached twice. Remove one.");
    wanted = refIds.map((id) => ({ id, role: "ref" as const }));
  } else if (mode === "frames") {
    if (!first) return bad(400, "Add a start frame.");
    wanted = [{ id: first, role: "first" as const }, ...(last ? [{ id: last, role: "last" as const }] : [])];
  }
  if (wanted.some((w) => !UUID.test(w.id))) return bad(400, "One of the images could not be read. Remove it and add it again.");

  const admin = createAdminClient();
  const refs: JobRef[] = [];
  const urls: string[] = [];
  if (wanted.length) {
    const { data, error } = await admin.from("gen_refs")
      .select("id, path, thumb_path, width, height")
      .eq("owner_id", ctx.me.id).in("id", [...new Set(wanted.map((w) => w.id))]);
    if (error) return bad(500, "Could not load your images. Try again.");
    const byId = new Map((data ?? []).map((r) => [r.id as string, r]));
    for (let i = 0; i < wanted.length; i++) {
      const row = byId.get(wanted[i].id);
      const label = wanted[i].role === "ref" ? `Image ${i + 1}` : wanted[i].role === "first" ? "The start frame" : "The end frame";
      if (!row) return bad(400, `${label} is no longer in your library. Remove it and add it again.`);
      const problem = refProblem(spec, Number(row.width), Number(row.height));
      if (problem) return bad(400, `${label} ${problem}. Swap it for another picture.`);
      refs.push({ id: row.id as string, path: row.path as string, thumb: (row.thumb_path as string | null) ?? null, role: wanted[i].role });
    }
    // addresses the provider can fetch the pictures from, good for a day (clips can sit in its queue)
    const { data: signed, error: signError } = await admin.storage.from("gen-refs").createSignedUrls(refs.map((r) => r.path), 86400);
    if (signError || !signed || signed.some((s) => !s.signedUrl)) return bad(500, "Could not prepare your images. Try again.");
    const byPath = new Map(signed.map((s) => [s.path, s.signedUrl]));
    for (const r of refs) urls.push(byPath.get(r.path) as string);
  }

  const clip: ClipRequest = {
    mode, prompt, duration, resolution, aspect, audio,
    refUrls: mode === "reference" ? urls : [],
    firstFrameUrl: mode === "frames" ? urls[0] : undefined,
    lastFrameUrl: mode === "frames" ? urls[1] : undefined,
  };
  // Kie can call the live site when a clip ends. Anywhere else, and for Revana (which does not call back),
  // clips are picked up by checking on them instead.
  const callback = process.env.VERCEL_ENV === "production" ? `${SITE.url}/api/generate/callback` : undefined;
  const settings = { duration, resolution, aspect, audio };
  const batch = crypto.randomUUID();

  const made: string[] = [];
  let refused: string | null = null;
  for (let i = 0; i < count; i++) {
    const { data, error } = await admin.rpc("gen_reserve", {
      p_user: ctx.me.id, p_batch: batch, p_model: spec.key, p_provider_model: buildFor(provider, spec, clip).model, p_mode: mode,
      p_prompt: prompt, p_settings: settings, p_refs: refs, p_seconds: duration, p_est: est,
    });
    const r = data as Reserve | null;
    if (error || !r) { refused = "Could not book this clip. Try again."; break; }
    if (!r.ok || !r.id) { refused = refusal(r, est); break; }
    const jobId = r.id;
    made.push(jobId);
    const now = new Date().toISOString();
    try {
      // Goes to the provider in use. If that one is out of money and the other is set up, the generator moves
      // over: this clip is re-priced and sent there, and so is every clip after it until the owner switches back.
      const sent = await sendOrMove(provider, spec, clip, {
        jobId, callback,
        price: (p) => estimateUsd(spec, resolution, duration, p, mode),
        moved: (to, estUsd, model) => admin.from("gen_jobs").update({ est_usd: estUsd, provider_model: model }).eq("id", jobId),
      });
      if (sent.moved) {
        provider = sent.provider;
        est = estimateUsd(spec, resolution, duration, provider, mode) ?? est;
      }
      // The clip is now rendering and will be charged. Its task id is the only way to find it again, so if
      // writing it down fails, try once more before moving on.
      const mark = () => admin.from("gen_jobs").update({ provider: sent.provider, provider_task_id: sent.taskId, status: "running", started_at: now }).eq("id", jobId);
      const { error: markError } = await mark();
      if (markError) await mark();
    } catch (e) {
      await admin.from("gen_jobs").update({ status: "failed", cost_usd: 0, error: sendFailureText(e), finished_at: now }).eq("id", jobId);
      // a dead key, an empty balance or a rate limit will fail the rest of the batch the same way: stop here
      if (stopsBatch(e)) break;
    }
  }

  const supabase = await createClient();
  let jobs: JobRow[] = [];
  if (made.length) {
    const { data } = await supabase.from("gen_jobs").select(JOB_COLS).in("id", made).order("created_at", { ascending: false });
    jobs = (data ?? []) as unknown as JobRow[];
  }
  const { data: budget } = await supabase.rpc("gen_my_budget");
  return NextResponse.json({ jobs: await viewsFor(supabase, jobs), budget, refused });
}
