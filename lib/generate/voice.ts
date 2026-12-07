import type { SupabaseClient } from "@supabase/supabase-js";
import { changeVoice, elevenConfigured, voiceFailure, voiceUsdPerMin } from "@/lib/generate/eleven";
import { aacFromMp4 } from "@/lib/generate/mp4audio";
import { VOICE_MODEL } from "@/lib/generate/models";
import { freshFileUrl } from "@/lib/generate/revana";
import type { VoiceTrack } from "@/lib/generate/types";

// Changing the voice on a finished clip. Server only.
//
// What happens: the clip's sound is taken out, sent through the ElevenLabs voice changer, and the result
// (an MP3 in the new voice, same words, same timing) is kept next to the clip for the creator to download
// and lay under the video. A voice change is written down in gen_jobs like a clip (model "eleven-voice", pointing
// at the clip it came from), so it sits under the same caps and shows on the spend page.

/** Needs the ElevenLabs key and the server's own database key (only the server writes what was made and its cost). */
export const voiceReady = () => elevenConfigured() && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

const BUCKET = "gen-audio";
const MAX_CLIP_BYTES = 300 * 1024 * 1024;
const ELEVEN_MAX_BYTES = 50 * 1024 * 1024;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

type VoiceRow = {
  id: string; source_job_id: string | null; settings: { voice_name?: string } | null; status: VoiceTrack["status"];
  est_usd: number | string; cost_usd: number | string | null; out_path: string | null; error: string | null;
  created_at: string; started_at: string | null;
};

/**
 * The voice changes made from these clips, by clip. Read as whoever `db` is, so the database decides what
 * comes back. Empty when the voice-change database script has not been run yet.
 */
export async function voicesFor(db: SupabaseClient, clipIds: string[]): Promise<Map<string, VoiceTrack[]>> {
  const out = new Map<string, VoiceTrack[]>();
  if (!clipIds.length) return out;
  const { data, error } = await db.from("gen_jobs")
    .select("id, source_job_id, settings, status, est_usd, cost_usd, out_path, error, created_at, started_at")
    .eq("model", VOICE_MODEL).in("source_job_id", clipIds).is("hidden_at", null).order("created_at", { ascending: true }).limit(400);
  if (error || !data?.length) return out;
  const rows = data as unknown as VoiceRow[];
  const paths = rows.map((r) => r.out_path).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: urls } = await db.storage.from(BUCKET).createSignedUrls(paths, 86400);
    for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
  }
  for (const r of rows) {
    if (!r.source_job_id) continue;
    const list = out.get(r.source_job_id) ?? [];
    list.push({
      id: r.id, voice: r.settings?.voice_name || "New voice", status: r.status,
      url: r.status === "done" && r.out_path ? signed.get(r.out_path) ?? null : null,
      usd: r.status === "failed" ? 0 : Number(r.cost_usd ?? r.est_usd), error: r.error,
      created_at: r.created_at, started_at: r.started_at,
    });
    out.set(r.source_job_id, list);
  }
  return out;
}

/**
 * A voice change takes seconds. One still open after three minutes was cut off part-way (the server stopped),
 * so it is closed, to stop it holding a queue slot and room under the cap for ever.
 */
export async function closeDeadVoices(admin: SupabaseClient, ownerId: string): Promise<void> {
  const now = new Date().toISOString();
  await admin.from("gen_jobs")
    .update({ status: "failed", cost_usd: 0, finished_at: now, checked_at: now, error: "The voice change did not finish. Try again. If ElevenLabs shows a charge for it, tell your manager." })
    .eq("owner_id", ownerId).eq("model", VOICE_MODEL).in("status", ["queued", "running"]).lt("created_at", new Date(Date.now() - 180000).toISOString());
}

class Plain extends Error {}

export type VoiceWork = {
  id: string; ownerId: string; voiceId: string; estUsd: number;
  /** The clip whose sound is being changed. */
  source: { provider: string; provider_task_id: string | null; result_urls: string[] | null };
};

/** Does one voice change from start to finish and writes down how it ended. Never throws. */
export async function runVoiceChange(admin: SupabaseClient, w: VoiceWork): Promise<void> {
  const close = (patch: Record<string, unknown>) => {
    const now = new Date().toISOString();
    return admin.from("gen_jobs").update({ ...patch, finished_at: now, checked_at: now }).eq("id", w.id).eq("status", "running");
  };
  try {
    // 1. the clip's file. Revana's addresses are short-lived, so a fresh one is asked for.
    const fresh = w.source.provider === "revana" && w.source.provider_task_id ? await freshFileUrl(w.source.provider_task_id) : null;
    const url = fresh ?? w.source.result_urls?.[0] ?? "";
    if (!/^https:\/\//.test(url)) throw new Plain("This clip's file is gone, so its voice cannot be changed. Not charged.");
    let res: Response;
    try { res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30000) }); } catch { throw new Plain("The clip's file could not be downloaded. Try again. Not charged."); }
    if (!res.ok) throw new Plain("The clip's file could not be opened. It may have been deleted by now. Not charged.");
    if (Number(res.headers.get("content-length")) > MAX_CLIP_BYTES) throw new Plain("This clip's file is too big to work on. Not charged.");
    const clip = new Uint8Array(await res.arrayBuffer());

    // 2. its sound. Taken out when it can be, which makes the upload a hundred times smaller.
    //    Otherwise the whole clip is sent and ElevenLabs is left to find the sound in it.
    const sound = aacFromMp4(clip);
    if (!sound && clip.byteLength > ELEVEN_MAX_BYTES) throw new Plain("This clip is over 50 MB, more than ElevenLabs takes. Make it at a lower resolution. Not charged.");

    // 3. the voice changer
    const made = sound ? await changeVoice(sound, "clip.aac", "audio/aac", w.voiceId) : await changeVoice(clip, "clip.mp4", "video/mp4", w.voiceId);

    // 4. keep the result, filed under the creator
    const path = `${w.ownerId}/${w.id}.mp3`;
    const { error: upError } = await admin.storage.from(BUCKET).upload(path, made.audio, { contentType: "audio/mpeg", upsert: true });
    if (upError) throw new Plain("The new voice was made but could not be saved. Tell your manager: ElevenLabs will have charged for it.");
    // ElevenLabs charges 1,000 credits a minute and says how many this took. If it does not say, the estimate stands.
    const cost = made.credits !== null ? round4((made.credits / 1000) * voiceUsdPerMin()) : w.estUsd;
    await close({ status: "done", out_path: path, cost_usd: cost, credits: made.credits, error: null });
  } catch (e) {
    await close({ status: "failed", cost_usd: 0, credits: 0, error: e instanceof Plain ? e.message : voiceFailure(e) });
  }
}
