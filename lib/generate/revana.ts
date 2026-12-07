import type { ClipRequest } from "@/lib/generate/kie";
import type { ModelKey, ModelSpec } from "@/lib/generate/models";

/**
 * The only file that talks to Revana (revana.si), the second provider the generator can send clips to.
 * Server only: it reads REVANA_API_KEY, which must never reach the browser.
 *
 * How the provider works: you create a "generation" and get its id back, the clip renders for a few minutes,
 * and the result is read with that id. It does not call us when a clip ends, so clips are picked up by
 * checking on them (the creator's screen does that every few seconds while something is rendering).
 * It bills in dollars and says what each clip cost. A clip that fails costs nothing.
 *
 * Request shapes were taken from the provider's own spec on 7 Dec 2026 (revana.si/openapi.json and
 * revana.si/data/models.json): Seedance 2.5 and Wan 3.0 field by field. MAGI-2's entry would not load that
 * day, so it is sent with the same field names the spec gives every video model. Treat MAGI-2 on Revana as
 * unproven until one real clip runs.
 */

const BASE = "https://api.revana.si";

export const revanaConfigured = () => !!process.env.REVANA_API_KEY;

export class RevanaError extends Error {
  /** HTTP status. 0 when the key is missing, -1 when the provider did not answer. */
  status: number;
  /** The provider's own word for what went wrong, when it gives one ("invalid_input", "model_busy"). */
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type ErrorBody = { error?: { code?: string; message?: string } | string; message?: string; detail?: string };

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.REVANA_API_KEY;
  if (!key) throw new RevanaError(0, "no_key", "REVANA_API_KEY is not set");
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new RevanaError(-1, "no_answer", "The provider did not answer in time");
  }
  let json: unknown = null;
  try { json = await res.json(); } catch { /* not JSON: handled below */ }
  if (!res.ok || !json) {
    const b = (json ?? {}) as ErrorBody;
    const inner = typeof b.error === "object" && b.error ? b.error : null;
    const message = inner?.message || (typeof b.error === "string" ? b.error : "") || b.message || b.detail || `HTTP ${res.status}`;
    throw new RevanaError(res.status, inner?.code ?? "", String(message));
  }
  return json as T;
}

/** What to tell a creator when the provider refuses to take a clip. Nothing is charged in any of these cases. */
export function revanaSendFailure(e: unknown): string {
  const status = e instanceof RevanaError ? e.status : 0;
  const code = e instanceof RevanaError ? e.code : "";
  const detail = e instanceof Error ? e.message : "";
  if (status === 401 || status === 403) return "The generator's provider key is not working. Tell your manager. Not charged.";
  if (status === 402) return "The team's generation balance has run out. Tell your manager. Not charged.";
  if (status === 429) return "Too many clips are being sent at once. Wait a minute and try again. Not charged.";
  if (status === -1) return "The provider did not answer. Try again. Not charged.";
  if (code === "max_cost_exceeded") return "The provider's price for this clip is higher than the price shown here. Tell your manager. Not charged.";
  if (code === "content_policy") return "The model's content filter blocked the prompt or one of the images. Change it and try again. Not charged.";
  if (status === 400 || status === 422) return `The model turned this request down: ${detail.slice(0, 300)}. Not charged.`;
  if (status >= 500) return "The provider is having trouble right now. Try again shortly. Not charged.";
  return `The clip could not be sent${detail ? ` (${detail.slice(0, 200)})` : ""}. Not charged.`;
}

// ---------- building a request ----------
const MODEL_ID: Record<ModelKey, string> = { "seedance-2-5": "seedance-2.5", "wan-3-0": "wan-3.0", "magi-2": "magi-2" };

/** The provider's model name and input for one clip. In frames mode the clip takes its shape from the start frame. */
export function buildRevana(spec: ModelSpec, r: ClipRequest): { model: string; input: Record<string, unknown> } {
  const input: Record<string, unknown> = { prompt: r.prompt, resolution: r.resolution, duration: r.duration, audio: r.audio };
  if (r.mode === "frames") {
    input.image_url = r.firstFrameUrl;
    if (r.lastFrameUrl) input.end_image_url = r.lastFrameUrl;
    // Seedance and Wan would otherwise fall back to 16:9 whatever the frame's shape. MAGI-2's options are not
    // published, so it is left to follow the frame on its own.
    if (spec.key !== "magi-2") input.aspect_ratio = "adaptive";
  } else {
    input.aspect_ratio = r.aspect;
    if (r.mode === "reference") input.image_urls = r.refUrls;
  }
  return { model: MODEL_ID[spec.key], input };
}

/** The most the provider may charge for a clip: the estimate plus half again, so a small price change does not block every clip but a big one does. */
export const maxCost = (estUsd: number) => Math.min(100, Math.max(0.05, Math.ceil(estUsd * 150) / 100));

// ---------- calls ----------
/**
 * Sends a clip. Returns the provider's id for it. `ourId` is the clip's id on our side: sending the same id
 * twice gives back the same clip instead of making (and charging for) a second one.
 */
export async function createGeneration(model: string, input: Record<string, unknown>, ourId: string, estUsd: number): Promise<string> {
  const data = await call<{ id?: string }>("/v1/generations", {
    method: "POST",
    headers: { "Idempotency-Key": ourId },
    body: JSON.stringify({ model, input, max_cost_usd: maxCost(estUsd) }),
  });
  if (!data?.id) throw new RevanaError(0, "no_id", "The provider took the request but gave no id");
  return data.id;
}

export type RevanaClip = {
  state: "queuing" | "generating" | "success" | "fail";
  resultUrls: string[];
  failCode: string | null;
  failMsg: string | null;
  /** Dollars charged. Set once the clip succeeds, 0 when it fails. */
  costUsd: number | null;
};

type RawGeneration = {
  status?: string; cost_usd?: number | null;
  output?: { urls?: unknown } | null;
  error?: { code?: string; message?: string } | null;
};

/** Where a clip stands. Throws RevanaError 404 when the provider has no such clip. */
export async function getGeneration(id: string): Promise<RevanaClip> {
  const d = await call<RawGeneration>(`/v1/generations/${encodeURIComponent(id)}`);
  const urls = Array.isArray(d?.output?.urls) ? d.output.urls.filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u)) : [];
  const state = d?.status === "succeeded" ? "success" : d?.status === "failed" ? "fail" : d?.status === "queued" ? "queuing" : "generating";
  return {
    state, resultUrls: urls,
    failCode: d?.error?.code || null,
    failMsg: d?.error?.message || null,
    costUsd: typeof d?.cost_usd === "number" ? d.cost_usd : null,
  };
}

/** Dollars left on the provider account that can still be spent. */
export async function getRevanaBalance(): Promise<number> {
  const d = await call<{ available_usd?: number }>("/v1/balance");
  return Number(d?.available_usd) || 0;
}

/**
 * A fresh address for a finished clip's file. The provider hands out short-lived addresses, so the one it
 * gave when the clip finished may have stopped working: this asks for a new one each time.
 */
export async function freshFileUrl(id: string): Promise<string | null> {
  const key = process.env.REVANA_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`${BASE}/v1/generations/${encodeURIComponent(id)}/content`, {
      headers: { Authorization: `Bearer ${key}` }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    const to = res.headers.get("location");
    return to && /^https:\/\//.test(to) ? to : null;
  } catch {
    return null;
  }
}
