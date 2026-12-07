import type { VoiceOption } from "@/lib/generate/types";
import { VOICE_USD_PER_MIN } from "@/lib/generate/models";

/**
 * The only file that talks to ElevenLabs. Server only: it reads ELEVENLABS_API_KEY, which must never reach
 * the browser. Two things are used: the list of voices on the team's account, and the voice changer, which
 * takes a recording and gives the same performance back in another voice with the timing unchanged.
 *
 * Shapes were taken from ElevenLabs' API reference on 7 Dec 2026. The voice changer is billed at 1,000
 * credits a minute of sound, out of the team's ElevenLabs plan.
 */

const BASE = "https://api.elevenlabs.io";
const MODEL = () => process.env.ELEVENLABS_STS_MODEL || "eleven_multilingual_sts_v2";

export const elevenConfigured = () => !!process.env.ELEVENLABS_API_KEY;

/** Dollars per minute of sound, for the estimate and the spend page. Set ELEVENLABS_USD_PER_MIN to what a minute costs on the team's plan. */
export function voiceUsdPerMin(): number {
  const n = Number(process.env.ELEVENLABS_USD_PER_MIN);
  return n > 0 && n < 10 ? n : VOICE_USD_PER_MIN;
}

export class ElevenError extends Error {
  /** HTTP status. 0 when the key is missing, -1 when ElevenLabs did not answer. */
  status: number;
  /** ElevenLabs' own word for what went wrong ("quota_exceeded", "voice_not_found"), when it gives one. */
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fail(res: Response): Promise<never> {
  let code = "", message = `HTTP ${res.status}`;
  try {
    const b = (await res.json()) as { detail?: { status?: string; code?: string; message?: string } | string };
    if (typeof b.detail === "string") message = b.detail;
    else if (b.detail) { code = b.detail.status ?? b.detail.code ?? ""; message = b.detail.message ?? message; }
  } catch { /* not JSON: the status is all there is */ }
  throw new ElevenError(res.status, code, message);
}

async function send(path: string, init: RequestInit, ms: number): Promise<Response> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new ElevenError(0, "no_key", "ELEVENLABS_API_KEY is not set");
  try {
    return await fetch(`${BASE}${path}`, { ...init, headers: { "xi-api-key": key, ...(init.headers ?? {}) }, cache: "no-store", signal: AbortSignal.timeout(ms) });
  } catch {
    throw new ElevenError(-1, "no_answer", "ElevenLabs did not answer in time");
  }
}

/** What to tell a creator when a voice change does not go through. */
export function voiceFailure(e: unknown): string {
  const status = e instanceof ElevenError ? e.status : 0;
  const code = e instanceof ElevenError ? e.code : "";
  const detail = e instanceof Error ? e.message : "";
  if (code === "quota_exceeded") return "The team's ElevenLabs credits have run out. Tell your manager. Not charged.";
  if (status === 401 || status === 403) return "The ElevenLabs key is not working. Tell your manager. Not charged.";
  if (code === "voice_not_found" || status === 404) return "That voice is no longer on the ElevenLabs account. Pick another one. Not charged.";
  if (status === 429) return "ElevenLabs is busy right now. Try again in a minute. Not charged.";
  if (status === -1) return "ElevenLabs did not answer. Try again. Not charged.";
  if (status === 400 || status === 422) return `ElevenLabs turned this clip's sound down: ${detail.slice(0, 240)}. Not charged.`;
  return `The voice could not be changed${detail ? ` (${detail.slice(0, 200)})` : ""}. Not charged.`;
}

// ---------- voices ----------
type RawVoice = { voice_id?: string; name?: string; category?: string; labels?: Record<string, string> | null; preview_url?: string | null };
let cached: { at: number; voices: VoiceOption[] } | null = null;

/**
 * Every voice on the team's ElevenLabs account, the team's own (cloned, designed, professional) first.
 * Kept for five minutes so opening the picker does not ask ElevenLabs every time. `fresh` asks again anyway,
 * for when a voice that was only just saved is not in the kept list.
 */
export async function listVoices(fresh = false): Promise<VoiceOption[]> {
  if (!fresh && cached && Date.now() - cached.at < 300000) return cached.voices;
  const out: VoiceOption[] = [];
  let token = "";
  for (let page = 0; page < 6; page++) {
    const res = await send(`/v2/voices?page_size=100&include_total_count=false${token ? `&next_page_token=${encodeURIComponent(token)}` : ""}`, {}, 15000);
    if (!res.ok) await fail(res);
    const d = (await res.json()) as { voices?: RawVoice[]; has_more?: boolean; next_page_token?: string | null };
    for (const v of d.voices ?? []) {
      if (!v.voice_id || !v.name) continue;
      const l = v.labels ?? {};
      out.push({
        id: v.voice_id, name: v.name,
        tags: [l.gender, l.accent, l.age, l.descriptive ?? l.description].filter((t): t is string => !!t).map((t) => t.replace(/_/g, " ")).slice(0, 4),
        preview: v.preview_url && /^https:\/\//.test(v.preview_url) ? v.preview_url : null,
        own: !!v.category && v.category !== "premade",
      });
    }
    if (!d.has_more || !d.next_page_token) break;
    token = d.next_page_token;
  }
  out.sort((a, b) => Number(b.own) - Number(a.own) || a.name.localeCompare(b.name));
  cached = { at: Date.now(), voices: out };
  return out;
}

/**
 * Saves a new voice on the team's ElevenLabs account, cloned from a recording (ElevenLabs calls this an
 * instant voice clone). Returns the new voice's id. It uses one of the account's voice slots and no credits.
 */
export async function addVoice(name: string, description: string, file: Uint8Array, fileName: string, type: string): Promise<string> {
  const form = new FormData();
  form.append("name", name);
  form.append("description", description);
  // a clip has room sound under the speech. ElevenLabs is asked to clean that off before it learns the voice.
  form.append("remove_background_noise", "true");
  form.append("files", new Blob([file as BlobPart], { type }), fileName);
  const res = await send("/v1/voices/add", { method: "POST", body: form }, 50000);
  if (!res.ok) await fail(res);
  const d = (await res.json().catch(() => ({}))) as { voice_id?: string };
  if (!d.voice_id) throw new ElevenError(0, "no_id", "ElevenLabs took the recording but gave no voice back");
  cached = null; // the list has a new voice in it now
  return d.voice_id;
}

/** One sample of a voice ElevenLabs made up from a description. Not a saved voice yet. */
export type VoiceSample = { id: string; audio: string; seconds: number };

/** What every sample says, so they can be told apart by voice alone. ElevenLabs needs 100 characters or more. */
const SAMPLE_LINE = "Okay, so I have to tell you about this. I was not expecting much, but after three weeks I am kind of obsessed. Let me show you what I mean.";

/**
 * Makes up voices from a written description ("woman in her forties, American, warm, a little raspy") and
 * returns a few samples to listen to (ElevenLabs calls this voice design). Nothing is saved on the account
 * until one of them is kept.
 */
export async function designVoice(description: string): Promise<VoiceSample[]> {
  const res = await send("/v1/text-to-voice/design?output_format=mp3_44100_128", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice_description: description, text: SAMPLE_LINE }),
  }, 55000);
  if (!res.ok) await fail(res);
  const d = (await res.json().catch(() => ({}))) as { previews?: { audio_base_64?: string; generated_voice_id?: string; duration_secs?: number }[] };
  const out = (d.previews ?? [])
    .filter((p) => p.generated_voice_id && p.audio_base_64 && /^[A-Za-z0-9+/=]+$/.test(p.audio_base_64))
    .map((p) => ({ id: p.generated_voice_id as string, audio: p.audio_base_64 as string, seconds: Number(p.duration_secs) || 0 }));
  if (!out.length) throw new ElevenError(0, "no_samples", "ElevenLabs sent no samples back");
  return out;
}

/** Keeps one of the samples as a voice on the team's ElevenLabs account. Returns the new voice's id. Uses a voice slot. */
export async function keepDesignedVoice(name: string, description: string, sampleId: string): Promise<string> {
  const res = await send("/v1/text-to-voice", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice_name: name, voice_description: description, generated_voice_id: sampleId }),
  }, 30000);
  if (!res.ok) await fail(res);
  const d = (await res.json().catch(() => ({}))) as { voice_id?: string };
  if (!d.voice_id) throw new ElevenError(0, "no_id", "ElevenLabs kept the sample but gave no voice back");
  cached = null; // the list has a new voice in it now
  return d.voice_id;
}

/** What to tell a creator when a voice cannot be saved. */
export function saveVoiceFailure(e: unknown): string {
  const status = e instanceof ElevenError ? e.status : 0;
  const code = e instanceof ElevenError ? e.code : "";
  const detail = e instanceof Error ? e.message : "";
  if (/limit_reached|max.*voices|voice_limit/i.test(code) || /maximum (number|amount) of (custom )?voices/i.test(detail)) return "The ElevenLabs account has no room for another voice. Ask your manager to delete one that is not used.";
  if (/can_not_use_instant_voice_cloning|instant_voice_cloning|subscription/i.test(code)) return "The team's ElevenLabs plan does not include saving voices. Tell your manager.";
  if (code === "quota_exceeded") return "The team's ElevenLabs credits have run out. Tell your manager.";
  if (status === 401 || status === 403) return "The ElevenLabs key is not allowed to save voices. Tell your manager.";
  if (status === 429) return "ElevenLabs is busy right now. Try again in a minute.";
  if (status === -1) return "ElevenLabs did not answer. Try again.";
  if (status === 400 || status === 422) return `ElevenLabs could not make this voice: ${detail.slice(0, 240)}`;
  return `The voice could not be saved${detail ? ` (${detail.slice(0, 200)})` : ""}.`;
}

// ---------- the voice changer ----------
export type Changed = { audio: Uint8Array; credits: number | null };

/**
 * Sends a recording through the voice changer and returns it as an MP3 in the chosen voice. `name` and
 * `type` say what the recording is ("clip.aac", "audio/aac"). ElevenLabs takes up to 5 minutes and 50 MB.
 */
export async function changeVoice(file: Uint8Array, name: string, type: string, voiceId: string): Promise<Changed> {
  const body = () => {
    const form = new FormData();
    form.append("audio", new Blob([file as BlobPart], { type }), name);
    form.append("model_id", MODEL());
    return form;
  };
  const q = "?output_format=mp3_44100_128";
  // ElevenLabs renamed this endpoint. The new name is tried first and the old one if the new one is not there.
  let res = await send(`/v1/voice-changer/${encodeURIComponent(voiceId)}${q}`, { method: "POST", body: body() }, 50000);
  if (res.status === 404 || res.status === 405) {
    const old = await send(`/v1/speech-to-speech/${encodeURIComponent(voiceId)}${q}`, { method: "POST", body: body() }, 50000);
    // a missing voice is "not found" on both: keep the first answer unless the old endpoint really worked
    if (old.ok || (old.status !== 404 && old.status !== 405)) res = old;
  }
  if (!res.ok) await fail(res);
  const audio = new Uint8Array(await res.arrayBuffer());
  if (audio.byteLength < 200) throw new ElevenError(0, "empty", "ElevenLabs sent back an empty file");
  const cost = Number(res.headers.get("character-cost") ?? res.headers.get("x-character-count"));
  return { audio, credits: Number.isFinite(cost) && cost > 0 ? cost : null };
}
