import type { SupabaseClient } from "@supabase/supabase-js";
import { getAllProfiles, type Profile } from "@/lib/data";
import { getCredits, kieConfigured, usdPerCredit } from "@/lib/generate/kie";
import { PROVIDERS, VOICE_MODEL, type Provider } from "@/lib/generate/models";
import { activeProvider, providerConfigured } from "@/lib/generate/provider";
import { getRevanaBalance } from "@/lib/generate/revana";
import { JOB_COLS, missingKeys, viewsFor, type JobRow, type JobView } from "@/lib/generate/server";

// Everything the generator's "Spend and access" page shows, worked out here so the page itself only draws.
// Read as the signed-in team member, so the database decides what comes back.

type Access = { user_id: string; enabled: boolean; cap_usd: number | string | null; granted_at: string };
type Spend = { owner_id: string; clips: number | string; failed: number | string; seconds: number | string; usd: number | string; last_at: string | null };

export type TeamPeriod = { key: string; label: string; from: string | null; to: string | null };
export type TeamRow = {
  p: Profile; hasRow: boolean; enabled: boolean; on: boolean; ownCap: number | null; cap: number | null;
  usd: number; clips: number; failed: number; seconds: number; last: string | null; month: number;
};
export type TeamInvite = { id: string; code: string; name: string; cap_usd: number | null; active: boolean; expires_at: string | null; max_uses: number | null; uses: number };
/** One provider as the spend page shows it: whether its key is on the site and what is left on its account. */
export type TeamProvider = { key: Provider; name: string; keyName: string; keyOn: boolean; inUse: boolean; balanceUsd: number | null };
export type TeamData = {
  period: TeamPeriod; here: string; q: string;
  total: number; totalClips: number; totalSeconds: number; monthTotal: number;
  defaultCap: number; ceiling: number; maxRunning: number;
  credits: number | null; balanceUsd: number | null; keyOn: boolean; missing: string[];
  provider: Provider; providers: TeamProvider[];
  rows: TeamRow[]; top: number; onCount: number; offCount: number; candidates: Profile[];
  invites: TeamInvite[]; origin: string;
  byModel: { model: string; clips: number; seconds: number; usd: number }[];
  recent: { job: JobView; owner: string }[];
  now: number;
};

/** The date range a period covers. Months are calendar months in UTC, the same months the caps run on. */
export function teamPeriod(key: string | undefined): TeamPeriod {
  const now = new Date();
  const start = (offset: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString();
  if (key === "last") return { key, label: "Last month", from: start(-1), to: start(0) };
  if (key === "all") return { key, label: "All time", from: null, to: null };
  return { key: "month", label: "This month", from: start(0), to: null };
}

export async function loadTeam(supabase: SupabaseClient, sp: { period?: string; q?: string }, origin: string): Promise<TeamData> {
  const period = teamPeriod(sp.period);
  const here = `/generate/team${period.key === "month" ? "" : `?period=${period.key}`}`;
  const [people, accessRes, limitsRes, spendRes, monthRes, modelRes, inviteRes, recentRes, credits, revanaUsd, provider] = await Promise.all([
    getAllProfiles(),
    supabase.from("gen_access").select("user_id, enabled, cap_usd, granted_at"),
    supabase.from("gen_settings").select("default_cap_usd, team_ceiling_usd, max_running").eq("id", true).maybeSingle(),
    supabase.rpc("gen_spend", { p_from: period.from, p_to: period.to }),
    period.key === "month" ? Promise.resolve(null) : supabase.rpc("gen_spend", { p_from: teamPeriod("month").from, p_to: null }),
    supabase.rpc("gen_spend_by_model", { p_from: period.from, p_to: period.to }),
    supabase.from("gen_invites").select("id, code, name, cap_usd, active, expires_at, max_uses, uses").order("created_at", { ascending: false }),
    supabase.from("gen_jobs").select(JOB_COLS).neq("model", VOICE_MODEL).order("created_at", { ascending: false }).limit(8),
    kieConfigured() ? getCredits().catch(() => null) : Promise.resolve(null),
    providerConfigured("revana") ? getRevanaBalance().catch(() => null) : Promise.resolve(null),
    activeProvider(),
  ]);
  const kieUsd = credits === null ? null : credits * usdPerCredit();
  const providers: TeamProvider[] = PROVIDERS.map((p) => ({
    key: p.key, name: p.name, keyName: p.keyName, keyOn: providerConfigured(p.key), inUse: p.key === provider,
    balanceUsd: p.key === "revana" ? revanaUsd : kieUsd,
  }));
  const inUse = providers.find((p) => p.inUse) ?? providers[0];

  const limits = limitsRes.data ?? { default_cap_usd: 50, team_ceiling_usd: 1000, max_running: 4 };
  const defaultCap = Number(limits.default_cap_usd), ceiling = Number(limits.team_ceiling_usd);
  const access = new Map(((accessRes.data ?? []) as Access[]).map((a) => [a.user_id, a]));
  const spend = new Map(((spendRes.data ?? []) as Spend[]).map((s) => [s.owner_id, s]));
  // caps always run on this month, whatever period the table is showing
  const month = new Map((((monthRes ? monthRes.data : spendRes.data) ?? []) as Spend[]).map((s) => [s.owner_id, Number(s.usd)]));
  const recentRows = (recentRes.data ?? []) as unknown as JobRow[];
  const recentViews = await viewsFor(supabase, recentRows);
  const who = new Map(people.map((p) => [p.id, p]));

  // everyone who can generate or has ever spent, biggest spender first
  const rows: TeamRow[] = people
    .filter((p) => p.role === "owner" || access.has(p.id) || spend.has(p.id))
    .map((p) => {
      const a = access.get(p.id);
      const s = spend.get(p.id);
      const ownCap = a && a.cap_usd !== null && a.cap_usd !== undefined ? Number(a.cap_usd) : null;
      return {
        p, hasRow: !!a, enabled: !!a?.enabled, on: p.role === "owner" || !!a?.enabled,
        ownCap, cap: ownCap !== null ? ownCap : p.role === "owner" ? null : defaultCap,
        usd: Number(s?.usd ?? 0), clips: Number(s?.clips ?? 0), failed: Number(s?.failed ?? 0), seconds: Number(s?.seconds ?? 0),
        last: s?.last_at ?? null, month: month.get(p.id) ?? 0,
      };
    })
    .sort((x, y) => y.usd - x.usd || Number(y.on) - Number(x.on) || x.p.username.localeCompare(y.p.username));

  const q = (sp.q ?? "").trim();
  const off = people.filter((p) => p.role !== "owner" && !access.has(p.id));
  const needle = q.toLowerCase();
  return {
    period, here, q,
    total: [...spend.values()].reduce((a, s) => a + Number(s.usd), 0),
    totalClips: [...spend.values()].reduce((a, s) => a + Number(s.clips), 0),
    totalSeconds: [...spend.values()].reduce((a, s) => a + Number(s.seconds), 0),
    monthTotal: [...month.values()].reduce((a, n) => a + n, 0),
    defaultCap, ceiling, maxRunning: Number(limits.max_running),
    // the balance card shows the provider in use. Kie counts in credits, Revana in dollars.
    credits: provider === "kie" ? credits : null, balanceUsd: inUse.balanceUsd, keyOn: inUse.keyOn, missing: missingKeys(provider),
    provider, providers,
    rows, top: rows[0]?.usd ?? 0, onCount: rows.filter((r) => r.on).length, offCount: off.length,
    candidates: needle ? off.filter((p) => `${p.username} ${p.discord_username ?? ""}`.toLowerCase().includes(needle)).slice(0, 30) : [],
    invites: ((inviteRes.data ?? []) as (Omit<TeamInvite, "cap_usd"> & { cap_usd: number | string | null })[])
      .map((i) => ({ ...i, cap_usd: i.cap_usd === null ? null : Number(i.cap_usd) })),
    origin,
    byModel: ((modelRes.data ?? []) as { model: string; clips: number | string; seconds: number | string; usd: number | string }[])
      .map((m) => ({ model: m.model, clips: Number(m.clips), seconds: Number(m.seconds), usd: Number(m.usd) }))
      .sort((a, b) => b.usd - a.usd),
    recent: recentViews.map((job, i) => ({ job, owner: who.get(recentRows[i].owner_id)?.username ?? "Unknown" })),
    now: Date.now(),
  };
}
