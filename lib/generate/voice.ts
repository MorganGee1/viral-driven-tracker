import type { SupabaseClient } from "@supabase/supabase-js";
import { changeVoice, elevenConfigured, voiceFailure, voiceUsdPerMin } from "@/lib/generate/eleven";
import { aacFromMp4 } from "@/lib/generate/mp4audio";
import { KEEP_DAYS, VOICE_MODEL } from "@/lib/generate/models";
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

/** Something went wrong that the creator can be told as it is. */
export class Plain extends Error {}

/** Where a finished clip's file is. */
export type ClipSource = { provider: string; provider_task_id: string | null; result_urls: string[] | null };

/**
 * A clip's sound, ready to send to ElevenLabs. The sound is taken out of the clip when it can be, which
 * makes the upload a hundred times smaller. Otherwise the whole clip comes back and ElevenLabs is left to
 * find the sound in it. Throws a Plain error the creator can read.
 */
export async function clipSound(source: ClipSource): Promise<{ bytes: Uint8Array; name: string; type: string }> {
  // Revana's addresses are short-lived, so a fresh one is asked for
  const fresh = source.provider === "revana" && source.provider_task_id ? await freshFileUrl(source.provider_task_id) : null;
  const url = fresh ?? source.result_urls?.[0] ?? "";
  if (!/^https:\/\//.test(url)) throw new Plain("This clip's file is gone, so its voice cannot be used. Not charged.");
  let res: Response;
  try { res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30000) }); } catch { throw new Plain("The clip's file could not be downloaded. Try again. Not charged."); }
  if (!res.ok) throw new Plain("The clip's file could not be opened. It may have been deleted by now. Not charged.");
  if (Number(res.headers.get("content-length")) > MAX_CLIP_BYTES) throw new Plain("This clip's file is too big to work on. Not charged.");
  const clip = new Uint8Array(await res.arrayBuffer());
  const sound = aacFromMp4(clip);
  if (sound) return { bytes: sound, name: "clip.aac", type: "audio/aac" };
  if (clip.byteLength > ELEVEN_MAX_BYTES) throw new Plain("This clip is over 50 MB, more than ElevenLabs takes. Make it at a lower resolution. Not charged.");
  return { bytes: clip, name: "clip.mp4", type: "video/mp4" };
}

/** A finished clip of this creator's that has sound and whose file is still there, or why it cannot be used. */
export async function clipForVoice(admin: SupabaseClient, ownerId: string, clipId: string): Promise<{ clip: ClipSource & { id: string; model: string; prompt: string; seconds: number } } | { error: string; status: number }> {
  const { data } = await admin.from("gen_jobs")
    .select("id, model, provider, provider_task_id, prompt, settings, seconds, status, result_urls, finished_at")
    .eq("id", clipId).eq("owner_id", ownerId).maybeSingle();
  const c = data as (ClipSource & { id: string; model: string; prompt: string; seconds: number; status: string; settings: { audio?: boolean } | null; finished_at: string | null }) | null;
  if (!c || c.model === VOICE_MODEL) return { error: "That clip is not one of yours.", status: 404 };
  if (c.status !== "done") return { error: "Wait for the clip to finish first.", status: 400 };
  if (c.settings?.audio === false) return { error: "This clip was made without sound, so there is no voice in it.", status: 400 };
  const hasFile = c.provider === "revana" ? !!c.provider_task_id : !!c.result_urls?.[0];
  const expired = c.provider !== "revana" && !!c.finished_at && Date.now() > Date.parse(c.finished_at) + KEEP_DAYS * 86400000;
  if (!hasFile || expired) return { error: "This clip's file is gone. Make the clip again.", status: 400 };
  return { clip: c };
}

export type VoiceWork = {
  id: string; ownerId: string; voiceId: string; estUsd: number;
  /** The clip whose sound is being changed. */
  source: ClipSource;
};

/** Does one voice change from start to finish and writes down how it ended. Never throws. */
export async function runVoiceChange(admin: SupabaseClient, w: VoiceWork): Promise<void> {
  const close = (patch: Record<string, unknown>) => {
    const now = new Date().toISOString();
    return admin.from("gen_jobs").update({ ...patch, finished_at: now, checked_at: now }).eq("id", w.id).eq("status", "running");
  };
  try {
    // 1. the clip's sound
    const sound = await clipSound(w.source);

    // 2. the voice changer
    const made = await changeVoice(sound.bytes, sound.name, sound.type, w.voiceId);

    // 3. keep the result, filed under the creator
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
