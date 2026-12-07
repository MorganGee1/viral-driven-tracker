import {
  KieError, buildTask, createTask, getTask, kieConfigured, sendFailure, usdPerCredit, type ClipRequest,
} from "@/lib/generate/kie";
import { isProvider, type ModelSpec, type Provider } from "@/lib/generate/models";
import { RevanaError, buildRevana, createGeneration, getGeneration, revanaConfigured, revanaSendFailure } from "@/lib/generate/revana";
import { createAdminClient } from "@/lib/supabase/admin";

// One doorway to whichever provider renders the clips. The rest of the generator asks this file to send a
// clip or check on one and never cares which provider is behind it. Server only.
//
// Which provider is in use is one setting (gen_settings.provider) the owner changes on the spend page.
// A clip remembers the provider it was sent to, so clips already rendering finish where they started.

export const providerConfigured = (p: Provider) => (p === "revana" ? revanaConfigured() : kieConfigured());

/** The provider new clips go to. Kie when the setting cannot be read (the column is missing, or no server key). */
export async function activeProvider(): Promise<Provider> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return "kie";
  try {
    const { data } = await createAdminClient().from("gen_settings").select("provider").eq("id", true).maybeSingle();
    const p = (data as { provider?: unknown } | null)?.provider;
    return isProvider(p) ? p : "kie";
  } catch {
    return "kie";
  }
}

/** Makes `to` the provider for new clips. Used when the one in use runs out of money mid-send. */
export async function switchProvider(to: Provider): Promise<boolean> {
  try {
    const { error } = await createAdminClient().from("gen_settings")
      .update({ provider: to, updated_by: null, updated_at: new Date().toISOString() }).eq("id", true);
    return !error;
  } catch {
    return false;
  }
}

/** The provider's own model name and input for one clip. */
export const buildFor = (p: Provider, spec: ModelSpec, r: ClipRequest) => (p === "revana" ? buildRevana(spec, r) : buildTask(spec, r));

/** Sends a clip to a provider and returns that provider's id for it. Throws when the provider refuses it. */
export function sendTo(
  p: Provider, task: { model: string; input: Record<string, unknown> }, o: { jobId: string; estUsd: number; callback?: string },
): Promise<string> {
  return p === "revana" ? createGeneration(task.model, task.input, o.jobId, o.estUsd) : createTask(task.model, task.input, o.callback);
}

export type Sent = { provider: Provider; taskId: string; moved: boolean };

/**
 * Sends a clip to the provider in use. If that provider says its account has run out of money and the other
 * provider's key is set, the generator moves over: the setting is changed so every later clip goes to the
 * other one too, this clip is re-priced at the other one's price (`moved` is told, to write that down) and
 * sent there. Any other refusal, or a move that cannot be made, comes back as the first provider's error.
 */
export async function sendOrMove(
  p: Provider, spec: ModelSpec, clip: ClipRequest,
  o: {
    jobId: string; callback?: string;
    /** What this clip costs on a provider. Null when that provider cannot make it. */
    price: (p: Provider) => number | null;
    moved?: (to: Provider, estUsd: number, model: string) => PromiseLike<unknown>;
    switchTo?: (to: Provider) => Promise<boolean>;
  },
): Promise<Sent> {
  const go = (to: Provider, estUsd: number) =>
    sendTo(to, buildFor(to, spec, clip), { jobId: o.jobId, estUsd, callback: to === "kie" ? o.callback : undefined });
  const est = o.price(p);
  if (est === null) throw new Error("This model cannot be priced on the provider in use.");
  try {
    return { provider: p, taskId: await go(p, est), moved: false };
  } catch (e) {
    const other: Provider = p === "kie" ? "revana" : "kie";
    const otherEst = o.price(other);
    if (!outOfMoney(e) || otherEst === null || !providerConfigured(other) || !(await (o.switchTo ?? switchProvider)(other))) throw e;
    await o.moved?.(other, otherEst, buildFor(other, spec, clip).model);
    return { provider: other, taskId: await go(other, otherEst), moved: true };
  }
}

export type ClipState = {
  state: "waiting" | "queuing" | "generating" | "success" | "fail";
  resultUrls: string[];
  failCode: string | null;
  failMsg: string | null;
  /** The provider's own units for the charge, written down as they come. */
  credits: number | null;
  /** The charge in dollars, when the provider says it. */
  costUsd: number | null;
};

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Where a clip stands at the provider it was sent to. */
export async function checkAt(p: Provider, taskId: string): Promise<ClipState> {
  if (p === "revana") {
    const g = await getGeneration(taskId);
    // Revana sells 100 credits to the dollar, so a clip's credits are its dollars times 100.
    return { ...g, credits: g.costUsd === null ? null : Math.round(g.costUsd * 10000) / 100 };
  }
  const t = await getTask(taskId);
  return { ...t, costUsd: t.credits === null ? null : round4(t.credits * usdPerCredit()) };
}

/** What to tell a creator when a provider refuses to take a clip. */
export const sendFailureText = (e: unknown) => (e instanceof RevanaError ? revanaSendFailure(e) : sendFailure(e));

/** A dead key, an empty balance or a rate limit will fail the rest of a batch the same way. */
export function stopsBatch(e: unknown): boolean {
  if (e instanceof RevanaError) return [401, 402, 403, 429].includes(e.status);
  return e instanceof KieError && [401, 402, 429, 455].includes(e.code);
}

/** The provider said the account has no money left. */
export const outOfMoney = (e: unknown) => (e instanceof RevanaError ? e.status === 402 : e instanceof KieError && e.code === 402);

/** The provider has no record of the clip at all. */
export const notFound = (e: unknown) => (e instanceof RevanaError ? e.status === 404 : e instanceof KieError && e.code === 422);
