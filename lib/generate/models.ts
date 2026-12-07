// The models the generator offers, what each accepts and what each costs.
// Shared by the screen (to show prices and limits) and the server (to check a request and price it).
// No secrets and no network calls in here.
//
// Prices are the provider's list price in US dollars per second of finished video, with image references
// only (no reference videos). There are two providers and each has its own prices: kie.ai (checked 5 Dec 2026,
// the `resolutions` on each model below) and Revana (checked 7 Dec 2026, the REVANA table further down).
// The price a clip is finally recorded at comes from what the provider says it charged, not from these
// tables: they are for the estimate shown before sending and for holding room under a cap while a clip renders.

/** Who renders the clips. The owner picks one on the spend page. */
export type Provider = "kie" | "revana";
export const PROVIDERS: { key: Provider; name: string; keyName: string }[] = [
  { key: "kie", name: "Kie", keyName: "KIE_API_KEY" },
  { key: "revana", name: "Revana", keyName: "REVANA_API_KEY" },
];
export const isProvider = (v: unknown): v is Provider => v === "kie" || v === "revana";
export const providerName = (p: string | null | undefined) => PROVIDERS.find((x) => x.key === p)?.name ?? "Kie";

export type ModelKey = "seedance-2-5" | "wan-3-0" | "magi-2";
export type Resolution = "480p" | "720p" | "1080p";
export type Aspect = "9:16" | "16:9" | "1:1" | "3:4" | "4:3" | "21:9";
/** text: prompt only. reference: prompt plus images it names as @Image1, @Image2. frames: a start frame, and optionally an end frame. */
export type Mode = "text" | "reference" | "frames";

export type ModelSpec = {
  key: ModelKey;
  name: string;
  maker: string;
  /** One line a creator reads when picking. */
  line: string;
  resolutions: { key: Resolution; usdPerSec: number }[];
  defaultResolution: Resolution;
  aspects: Aspect[];
  duration: { min: number; max: number; fallback: number };
  maxRefs: number;
  promptMax: number;
  /** Width divided by height that a reference image must sit between, and its shortest allowed side in pixels. */
  refShape: { minRatio: number; maxRatio: number; minSide: number };
  /** How long a clip usually takes, said plainly. */
  typical: string;
};

export const MODELS: ModelSpec[] = [
  {
    key: "seedance-2-5",
    name: "Seedance 2.5",
    maker: "ByteDance",
    line: "The one the team's prompt template is written for. The most expensive of the three.",
    resolutions: [
      { key: "480p", usdPerSec: 0.14 },
      { key: "720p", usdPerSec: 0.315 },
      { key: "1080p", usdPerSec: 0.79 },
    ],
    defaultResolution: "720p",
    aspects: ["9:16", "16:9", "1:1", "3:4", "4:3", "21:9"],
    duration: { min: 4, max: 30, fallback: 12 },
    maxRefs: 9,
    promptMax: 20000,
    refShape: { minRatio: 0.4, maxRatio: 2.5, minSide: 300 },
    typical: "3 to 6 minutes",
  },
  {
    key: "wan-3-0",
    name: "Wan 3.0",
    maker: "Alibaba",
    line: "A fraction of Seedance's price at the same resolution.",
    resolutions: [
      { key: "480p", usdPerSec: 0.04 },
      { key: "720p", usdPerSec: 0.08 },
      { key: "1080p", usdPerSec: 0.16 },
    ],
    defaultResolution: "720p",
    aspects: ["9:16", "16:9", "1:1", "3:4", "4:3"],
    duration: { min: 2, max: 30, fallback: 12 },
    maxRefs: 9,
    promptMax: 20000,
    refShape: { minRatio: 0.125, maxRatio: 8, minSide: 240 },
    typical: "2 to 4 minutes",
  },
  {
    key: "magi-2",
    name: "MAGI-2",
    maker: "Sand AI",
    line: "1080p with sound at one flat price per second.",
    resolutions: [{ key: "1080p", usdPerSec: 0.088 }],
    defaultResolution: "1080p",
    aspects: ["9:16", "16:9", "1:1", "3:4", "4:3", "21:9"],
    duration: { min: 4, max: 30, fallback: 12 },
    maxRefs: 9,
    promptMax: 15000,
    // The provider does not publish MAGI-2's picture limits. Held to Seedance's, the strictest we know, until one real clip shows otherwise.
    refShape: { minRatio: 0.4, maxRatio: 2.5, minSide: 300 },
    typical: "3 to 6 minutes",
  },
];

export const MODEL_KEYS = MODELS.map((m) => m.key);
export const getModel = (key: string | null | undefined): ModelSpec | undefined => MODELS.find((m) => m.key === key);
/**
 * Not a video model: the ElevenLabs voice changer, run on a finished clip's sound. It is booked and counted
 * like a clip (so it sits under the same caps and shows on the spend page), under this name.
 */
export const VOICE_MODEL = "eleven-voice";
/** ElevenLabs bills the voice changer by the minute of sound. This is its listed API price, used for the estimate. */
export const VOICE_USD_PER_MIN = 0.12;
export const estimateVoiceUsd = (seconds: number, usdPerMin: number = VOICE_USD_PER_MIN) => Math.round((seconds / 60) * usdPerMin * 10000) / 10000;

export const modelName = (key: string) => (key === VOICE_MODEL ? "Voice changer" : getModel(key)?.name ?? key);

export const MAX_BATCH = 4;
/** Kie keeps a finished file for this many days. After that the link is dead. Revana does not publish a number. */
export const KEEP_DAYS = 14;

/**
 * Revana's list price per second (revana.si/pricing, 7 Dec 2026). `frames` is its dearer rate for a clip that
 * starts from an exact first frame, which only Seedance 2.5 has.
 */
const REVANA: Record<ModelKey, { std: Partial<Record<Resolution, number>>; frames?: Partial<Record<Resolution, number>> }> = {
  "seedance-2-5": { std: { "480p": 0.09, "720p": 0.21, "1080p": 0.52 }, frames: { "480p": 0.11, "720p": 0.25, "1080p": 0.55 } },
  "wan-3-0": { std: { "480p": 0.045, "720p": 0.075, "1080p": 0.145 } },
  "magi-2": { std: { "1080p": 0.075 } },
};

/** Dollars per second for this model, resolution and provider. Null when the model does not offer that resolution. */
export function ratePerSec(spec: ModelSpec, resolution: Resolution, provider: Provider = "kie", mode: Mode = "reference"): number | null {
  const kie = spec.resolutions.find((r) => r.key === resolution)?.usdPerSec ?? null;
  if (kie === null || provider === "kie") return kie;
  const p = REVANA[spec.key];
  return (mode === "frames" ? p.frames?.[resolution] : undefined) ?? p.std[resolution] ?? null;
}

/** Dollars for one clip, before sending. Null when the model does not offer that resolution. */
export function estimateUsd(spec: ModelSpec, resolution: Resolution, seconds: number, provider: Provider = "kie", mode: Mode = "reference"): number | null {
  const rate = ratePerSec(spec, resolution, provider, mode);
  if (rate === null) return null;
  return Math.round(rate * seconds * 10000) / 10000;
}

/** The cheapest and dearest per-second price a model has on a provider, for the model picker. */
export function rateRange(spec: ModelSpec, provider: Provider = "kie"): { low: number; high: number } {
  const all = spec.resolutions.map((r) => ratePerSec(spec, r.key, provider)).filter((n): n is number => n !== null);
  return { low: Math.min(...all), high: Math.max(...all) };
}

export const clampDuration = (spec: ModelSpec, seconds: number) =>
  Math.min(spec.duration.max, Math.max(spec.duration.min, Math.round(seconds) || spec.duration.fallback));

/** Why this picture cannot be a reference for this model, or null when it is fine. */
export function refProblem(spec: ModelSpec, width: number, height: number): string | null {
  if (!width || !height) return null;
  const ratio = width / height;
  if (Math.min(width, height) < spec.refShape.minSide) return `is too small for ${spec.name} (shortest side needs ${spec.refShape.minSide}px or more)`;
  if (ratio <= spec.refShape.minRatio) return `is too tall and narrow for ${spec.name}`;
  if (ratio >= spec.refShape.maxRatio) return `is too wide and flat for ${spec.name}`;
  return null;
}

export type Settings = { duration: number; resolution: Resolution; aspect: Aspect; audio: boolean };

/** Every "@Image3" style mention in a prompt, as the numbers it names. */
export function imageMentions(prompt: string): number[] {
  const out: number[] = [];
  for (const m of prompt.matchAll(/@Image\s?(\d{1,2})/gi)) out.push(Number(m[1]));
  return out;
}
export const MENTION_SPLIT = /(@Image\s?\d{1,2})/gi;

/**
 * What a prompt says about its own shape in its opening line ("9:16 vertical, 12s, synchronized audio"),
 * so the screen can warn when the settings below it say something else. Reads the first 300 characters only.
 */
export function promptSpec(prompt: string): { aspect?: Aspect; seconds?: number } {
  const head = prompt.slice(0, 300);
  const out: { aspect?: Aspect; seconds?: number } = {};
  const a = head.match(/(?<![\d:])(9:16|16:9|1:1|3:4|4:3|21:9)(?![\d:])/);
  if (a) out.aspect = a[1] as Aspect;
  const s = head.match(/(?<![\d.:-])(\d{1,2})\s?(?:s|sec|secs|seconds)\b/i);
  if (s) out.seconds = Number(s[1]);
  return out;
}

export const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
/** Per-second prices need a third decimal: $0.088. */
export const usdRate = (n: number) => `$${n.toFixed(3).replace(/0$/, "")}`;
