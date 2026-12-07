import { after, NextResponse } from "next/server";
import { listVoices, voiceFailure, voiceUsdPerMin } from "@/lib/generate/eleven";
import { KEEP_DAYS, VOICE_MODEL, estimateVoiceUsd, usd } from "@/lib/generate/models";
import { getGenContext } from "@/lib/generate/server";
import type { VoiceTrack } from "@/lib/generate/types";
import { closeDeadVoices, runVoiceChange, voiceReady, voicesFor } from "@/lib/generate/voice";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * A creator presses "Change voice" on one of their finished clips. In order:
 *   1. who are they, and has the owner switched them on
 *   2. is the clip theirs, finished, with sound, and is its file still there
 *   3. is the voice really on the team's ElevenLabs account
 *   4. book it against their cap (refused here if it would go over)
 *   5. answer straight away, then do the work: the new voice shows up on the clip a few seconds later
 * A voice change that is refused or fails costs nothing and says why.
 */

const bad = (status: number, error: string) => NextResponse.json({ error }, { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try { return new URL(origin).host.toLowerCase() === host.toLowerCase(); } catch { return false; }
}

type Source = {
  id: string; model: string; provider: string; provider_task_id: string | null; mode: string; prompt: string;
  settings: { audio?: boolean } | null; seconds: number; status: string; result_urls: string[] | null; finished_at: string | null;
};
type Reserve = { ok: boolean; id?: string; reason?: string; left?: number; max?: number };

/**
 * Where the voice changes on these clips stand, plus what the creator has left to spend. The Voice tab asks
 * this every few seconds while one is being made. Read as the signed-in person, so only their own come back.
 */
export async function GET(request: Request) {
  const ctx = await getGenContext();
  if (!ctx) return bad(401, "You are signed out. Sign in again.");
  const ids = (new URL(request.url).searchParams.get("clips") ?? "").split(",").filter((id) => UUID.test(id)).slice(0, 60);
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) await closeDeadVoices(createAdminClient(), ctx.me.id);
  const supabase = await createClient();
  const found = await voicesFor(supabase, ids);
  const { data: budget } = await supabase.rpc("gen_my_budget");
  return NextResponse.json({ voices: Object.fromEntries(found), budget });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return bad(403, "This request did not come from the generator.");
  const ctx = await getGenContext();
  if (!ctx) return bad(401, "You are signed out. Sign in again.");
  if (!ctx.installed || !ctx.budget) return bad(503, "The generator is not set up yet.");
  if (!ctx.budget.can_use) return bad(403, "You do not have access to the generator. Ask your manager for an invite.");
  if (!voiceReady()) return bad(503, "Changing voices is not switched on yet. Tell your manager.");

  let body: Record<string, unknown>;
  try { body = (await request.json()) as Record<string, unknown>; } catch { return bad(400, "That request could not be read."); }
  const clipId = String(body.job ?? ""), voiceId = String(body.voiceId ?? "");
  if (!UUID.test(clipId)) return bad(400, "Which clip?");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(voiceId)) return bad(400, "Pick a voice.");

  const admin = createAdminClient();
  // the voice-change database script adds these two columns. Without them there is nowhere to write the result.
  const probe = await admin.from("gen_jobs").select("source_job_id, out_path").limit(1);
  if (probe.error) return bad(503, "Changing voices is not set up yet. Tell your manager.");

  const { data: found } = await admin.from("gen_jobs")
    .select("id, model, provider, provider_task_id, mode, prompt, settings, seconds, status, result_urls, finished_at")
    .eq("id", clipId).eq("owner_id", ctx.me.id).maybeSingle();
  const clip = found as Source | null;
  if (!clip || clip.model === VOICE_MODEL) return bad(404, "That clip is not one of yours.");
  if (clip.status !== "done") return bad(400, "Wait for the clip to finish first.");
  if (clip.settings?.audio === false) return bad(400, "This clip was made without sound, so there is no voice to change.");
  const hasFile = clip.provider === "revana" ? !!clip.provider_task_id : !!clip.result_urls?.[0];
  const expired = clip.provider !== "revana" && !!clip.finished_at && Date.now() > Date.parse(clip.finished_at) + KEEP_DAYS * 86400000;
  if (!hasFile || expired) return bad(400, "This clip's file is gone, so its voice cannot be changed. Make the clip again.");

  let voiceName = "";
  try {
    voiceName = (await listVoices()).find((v) => v.id === voiceId)?.name ?? "";
    // a voice saved a moment ago may not be in the kept list yet: ask ElevenLabs again before saying no
    if (!voiceName) voiceName = (await listVoices(true)).find((v) => v.id === voiceId)?.name ?? "";
  } catch (e) {
    return bad(502, voiceFailure(e));
  }
  if (!voiceName) return bad(400, "That voice is no longer on the ElevenLabs account. Pick another one.");

  const est = estimateVoiceUsd(clip.seconds, voiceUsdPerMin());
  const { data, error } = await admin.rpc("gen_reserve", {
    p_user: ctx.me.id, p_batch: null, p_model: VOICE_MODEL, p_provider_model: "elevenlabs/voice-changer", p_mode: "text",
    p_prompt: clip.prompt, p_settings: { voice_id: voiceId, voice_name: voiceName, source_model: clip.model }, p_refs: [],
    p_seconds: clip.seconds, p_est: est,
  });
  const r = data as Reserve | null;
  if (error || !r) return bad(500, "Could not book this voice change. Try again.");
  if (!r.ok || !r.id) {
    if (r.reason === "cap") return bad(400, `This is about ${usd(est)} and you have ${usd(Number(r.left ?? 0))} left this month. Ask your manager to raise your cap.`);
    if (r.reason === "ceiling") return bad(400, "The team's generation budget for this month is used up. Tell your manager.");
    if (r.reason === "busy") return bad(400, `You have ${r.max ?? 4} things in the queue already. Try again when one finishes.`);
    if (r.reason === "no_access") return bad(403, "You do not have access to the generator. Ask your manager for an invite.");
    return bad(500, "Could not book this voice change. Try again.");
  }
  const id = r.id, now = new Date().toISOString();
  const { error: markError } = await admin.from("gen_jobs")
    .update({ provider: "elevenlabs", source_job_id: clip.id, status: "running", started_at: now }).eq("id", id);
  if (markError) {
    await admin.from("gen_jobs").update({ status: "failed", cost_usd: 0, finished_at: now, error: "Could not start. Not charged." }).eq("id", id);
    return bad(500, "Could not start this voice change. Try again.");
  }

  // The answer goes back now. The work carries on after it, and the creator's screen picks the result up.
  after(() => runVoiceChange(admin, {
    id, ownerId: ctx.me.id, voiceId, estUsd: est,
    source: { provider: clip.provider, provider_task_id: clip.provider_task_id, result_urls: clip.result_urls },
  }));

  const track: VoiceTrack = { id, voice: voiceName, status: "running", url: null, usd: est, error: null, created_at: now, started_at: now };
  const { data: budget } = await (await createClient()).rpc("gen_my_budget");
  return NextResponse.json({ track, budget });
}
