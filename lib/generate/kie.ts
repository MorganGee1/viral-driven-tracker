import crypto from "node:crypto";
import type { Aspect, Mode, ModelSpec, Resolution } from "@/lib/generate/models";

/**
 * The only file that talks to kie.ai, the provider the generator sends clips to.
 * Server only: it reads KIE_API_KEY, which must never reach the browser.
 *
 * How the provider works: you create a task and get a task id back, the clip renders for a few minutes,
 * and the result is read with the task id. It can also call us when a task ends (see the callback route).
 * Every answer comes back as HTTP 200 with its real status in a "code" field, so that field is what is checked.
 *
 * Request shapes were taken from the provider's docs on 5 Dec 2026:
 *   Seedance 2.5  docs.kie.ai/market/bytedance/seedance-2-5
 *   Wan 3.0       docs.kie.ai/market/wan/3-0-video
 *   MAGI-2        kie.ai/magi-2 (its doc pages would not load that day, so the MAGI-2 fields below come from
 *                 the model page and a third-party write-up. Treat MAGI-2 as unproven until one real clip runs.)
 */

const BASE = "https://api.kie.ai";

export const kieConfigured = () => !!process.env.KIE_API_KEY;

/** Dollars per provider credit. $0.005 at list price. Set KIE_USD_PER_CREDIT if a top-up bonus changes it. */
export function usdPerCredit(): number {
  const n = Number(process.env.KIE_USD_PER_CREDIT);
  return n > 0 && n < 1 ? n : 0.005;
}

export class KieError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.KIE_API_KEY;
  if (!key) throw new KieError(0, "KIE_API_KEY is not set");
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new KieError(-1, "The provider did not answer in time");
  }
  let json: { code?: number; msg?: string; data?: T } | null = null;
  try { json = await res.json(); } catch { /* not JSON: handled below */ }
  const code = json?.code ?? res.status;
  if (!res.ok || code !== 200 || !json) throw new KieError(code, json?.msg || `HTTP ${res.status}`);
  return json.data as T;
}

/** What to tell a creator when the provider refuses to take a clip. Nothing is charged in any of these cases. */
export function sendFailure(e: unknown): string {
  const code = e instanceof KieError ? e.code : 0;
  const detail = e instanceof Error ? e.message : "";
  if (code === 401) return "The generator's provider key is not working. Tell your manager. Not charged.";
  if (code === 402) return "The team's generation balance has run out. Tell your manager. Not charged.";
  if (code === 429) return "Too many clips are being sent at once. Wait a minute and try again. Not charged.";
  if (code === 455) return "The provider is down for maintenance. Try again shortly. Not charged.";
  if (code === -1) return "The provider did not answer. Try again. Not charged.";
  if (code === 400 || code === 422) return `The model turned this request down: ${detail.slice(0, 300)}. Not charged.`;
  return `The clip could not be sent${detail ? ` (${detail.slice(0, 200)})` : ""}. Not charged.`;
}

/** What to tell a creator when a clip was accepted but failed while rendering. */
export function renderFailure(failCode: string | null | undefined, failMsg: string | null | undefined): string {
  const msg = (failMsg ?? "").trim();
  const lower = msg.toLowerCase();
  if (/sensitive|nsfw|moderat|safety|policy|violat|prohibit|inappropriate/.test(lower)) {
    return "The model's content filter blocked the prompt or one of the images. Change it and try again. Not charged.";
  }
  if (/timeout|timed out/.test(lower)) return "The model timed out on this clip. Try again. Not charged.";
  const what = msg ? msg.slice(0, 300).replace(/[.\s]+$/, "") : `The model failed on this clip${failCode ? ` (code ${failCode})` : ""}`;
  return `${what}. Not charged.`;
}

// ---------- building a request ----------
export type ClipRequest = {
  mode: Mode;
  prompt: string;
  /** Web addresses the provider can fetch, in the order the prompt names them (@Image1 first). */
  refUrls: string[];
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  duration: number;
  resolution: Resolution;
  aspect: Aspect;
  audio: boolean;
};

/** The provider's model name and input for one clip. In frames mode the clip takes its shape from the start frame. */
export function buildTask(spec: ModelSpec, r: ClipRequest): { model: string; input: Record<string, unknown> } {
  const frames: Record<string, unknown> =
    r.mode === "frames" ? { first_frame_url: r.firstFrameUrl, ...(r.lastFrameUrl ? { last_frame_url: r.lastFrameUrl } : {}) } : {};
  const refs: Record<string, unknown> = r.mode === "reference" ? { reference_image_urls: r.refUrls } : {};

  if (spec.key === "seedance-2-5") {
    return {
      model: "bytedance/seedance-2-5",
      input: {
        prompt: r.prompt, ...frames, ...refs,
        resolution: r.resolution,
        aspect_ratio: r.mode === "frames" ? "adaptive" : r.aspect,
        duration: r.duration,
        generate_audio: r.audio,
      },
    };
  }
  if (spec.key === "wan-3-0") {
    return {
      model: "wan/3-0-video",
      input: {
        prompt: r.prompt, ...frames, ...refs,
        resolution: r.resolution.toUpperCase(),
        aspect_ratio: r.mode === "frames" ? "adaptive" : r.aspect,
        duration: r.duration,
        audio: r.audio,
      },
    };
  }
  // MAGI-2: one provider model per mode. Image to video takes no aspect ratio, the clip follows the frame.
  const model = r.mode === "frames" ? "magi-2/image-to-video" : r.mode === "reference" ? "magi-2/reference-to-video" : "magi-2/text-to-video";
  return {
    model,
    input: {
      prompt: r.prompt, ...frames, ...refs,
      resolution: "1080p",
      ...(r.mode === "frames" ? {} : { aspect_ratio: r.aspect }),
      duration: r.duration,
      generate_audio: r.audio,
    },
  };
}

// ---------- calls ----------
/** Sends a clip. Returns the provider's task id. Throws KieError when the provider refuses it. */
export async function createTask(model: string, input: Record<string, unknown>, callBackUrl?: string): Promise<string> {
  const data = await call<{ taskId?: string }>("/api/v1/jobs/createTask", {
    method: "POST",
    body: JSON.stringify({ model, input, ...(callBackUrl ? { callBackUrl } : {}) }),
  });
  if (!data?.taskId) throw new KieError(0, "The provider took the request but gave no task id");
  return data.taskId;
}

export type KieTask = {
  state: "waiting" | "queuing" | "generating" | "success" | "fail";
  resultUrls: string[];
  failCode: string | null;
  failMsg: string | null;
  credits: number | null;
};

type RawTask = { state?: string; resultJson?: string; failCode?: string; failMsg?: string; creditsConsumed?: number };

/** Where a clip stands. Throws KieError 422 when the provider has no such task. */
export async function getTask(taskId: string): Promise<KieTask> {
  const d = await call<RawTask>(`/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`);
  let resultUrls: string[] = [];
  if (d?.resultJson) {
    try {
      const parsed = JSON.parse(d.resultJson) as { resultUrls?: unknown };
      if (Array.isArray(parsed.resultUrls)) resultUrls = parsed.resultUrls.filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u));
    } catch { /* leave empty */ }
  }
  const state = (["waiting", "queuing", "generating", "success", "fail"] as const).find((s) => s === d?.state) ?? "generating";
  return {
    state, resultUrls,
    failCode: d?.failCode || null,
    failMsg: d?.failMsg || null,
    credits: typeof d?.creditsConsumed === "number" ? d.creditsConsumed : null,
  };
}

/** Credits left on the provider account. */
export async function getCredits(): Promise<number> {
  const n = await call<number>("/api/v1/chat/credit");
  return Number(n) || 0;
}

/**
 * Checks that a callback came from the provider. Only used when KIE_WEBHOOK_KEY is set (the key is made on
 * the provider's settings page). The signature covers the task id and the time, not the body, which is why the
 * callback route never believes the body and always asks the provider for the clip's real state.
 */
export function callbackSigned(taskId: string, timestamp: string | null, signature: string | null): boolean {
  const key = process.env.KIE_WEBHOOK_KEY;
  if (!key) return true;
  if (!timestamp || !signature) return false;
  const expected = crypto.createHmac("sha256", key).update(`${taskId}.${timestamp}`).digest("base64");
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
