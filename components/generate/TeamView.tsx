import { AutoForm } from "@/components/app/AutoForm";
import { CopyButton } from "@/components/app/CopyButton";
import { Flash } from "@/components/app/Flash";
import { JobCard } from "@/components/generate/JobCard";
import type { Profile } from "@/lib/data";
import { genCreateInvite, genGrant, genSaveSettings, genSetCap, genSetEnabled, genSetInviteActive, genSetProvider } from "@/lib/generate/actions";
import { MODELS, modelName, providerName, ratePerSec, usd, usdRate } from "@/lib/generate/models";
import type { TeamData } from "@/lib/generate/team";
import { fmtDay, num } from "@/lib/util";

const minutes = (seconds: number) => (seconds >= 90 ? `${(seconds / 60).toFixed(1)} min` : `${seconds}s`);

function Person({ p }: { p: Profile }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-8 w-8 shrink-0 rounded-full" /> : <div className="h-8 w-8 shrink-0 rounded-full bg-line-2" />}
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">{p.username}</div>
        <div className="truncate font-mono text-xs text-ink-3">{p.discord_username ? `@${p.discord_username}` : p.role}</div>
      </div>
    </div>
  );
}

/**
 * The generator's "Spend and access" page. Owner only: nobody else can open it.
 * Top to bottom it answers: how much has gone, who spent it, who is allowed in, what the limits are,
 * and what is being made. It only draws. The numbers come from lib/generate/team.ts.
 */
export function TeamView({ data: d, ok, error }: { data: TeamData; ok?: string; error?: string }) {
  const { period, here, defaultCap, ceiling } = d;
  const ceilingUsed = ceiling > 0 ? Math.min(100, (d.monthTotal / ceiling) * 100) : 100;
  return (
    <div className="mx-auto max-w-6xl space-y-10 p-4 lg:p-8">
      <Flash ok={ok} error={error} />

      {d.missing.length > 0 && (
        <div className="rounded-lg border border-amber/40 bg-amber/10 px-4 py-3 text-sm leading-relaxed text-amber">
          Nobody can generate yet. Set <span className="font-mono">{d.missing.join(", ")}</span> in Vercel (Settings, Environment Variables), then redeploy.
        </div>
      )}

      {/* ---------- the money ---------- */}
      <div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <div className="label">Generator · {period.label}</div>
            <h1 className="mt-1 text-3xl font-medium">Who is spending what</h1>
          </div>
          <AutoForm className="ml-auto">
            <select name="period" defaultValue={period.key} className="select w-40 py-1.5" aria-label="Period">
              <option value="month">This month</option><option value="last">Last month</option><option value="all">All time</option>
            </select>
          </AutoForm>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-3">
          <div className="card p-4">
            <div className="label">Spent, {period.label.toLowerCase()}</div>
            <div className="big-number mt-1 text-3xl font-medium">{usd(d.total)}</div>
            <div className="mt-1 font-mono text-xs text-ink-3">{num(d.totalClips)} clips · {minutes(d.totalSeconds)} of video</div>
          </div>
          <div className="card p-4">
            <div className="label">This month against the ceiling</div>
            <div className="big-number mt-1 text-3xl font-medium">{usd(d.monthTotal)} <span className="text-base text-ink-3">of {usd(ceiling)}</span></div>
            <div className="mt-2 h-1.5 overflow-hidden rounded bg-line-2">
              <div className={`h-full rounded ${ceilingUsed >= 90 ? "bg-rose" : ceilingUsed >= 70 ? "bg-amber" : "bg-ink"}`} style={{ width: `${ceilingUsed}%` }} />
            </div>
            <div className="mt-2 font-mono text-xs leading-5 text-ink-3">At the ceiling nobody can send a clip until next month, or until it is raised.</div>
          </div>
          <div className="card p-4">
            <div className="label">{providerName(d.provider)} balance</div>
            <div className="big-number mt-1 text-3xl font-medium">{d.balanceUsd === null ? "n/a" : usd(d.balanceUsd)}</div>
            <div className="mt-1 font-mono text-xs leading-5 text-ink-3">
              {d.balanceUsd === null
                ? (d.keyOn ? "Could not read the balance from the provider just now." : "Shows once the provider key is set.")
                : d.credits !== null
                  ? `${num(Math.round(d.credits))} credits left on the account. At zero, clips stop.`
                  : "Left on the account. At zero, clips stop."}
            </div>
          </div>
        </div>
      </div>

      {/* ---------- who renders the clips ---------- */}
      <div>
        <div className="label">Provider · {providerName(d.provider)} in use</div>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          New clips go to the provider in use, and the prices creators see are that provider&apos;s. Clips already rendering finish where they started.
          If the one in use runs out of money and the other has its key set, the generator moves over by itself.
        </p>
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          {d.providers.map((p) => (
            <div key={p.key} className={`card flex flex-wrap items-center gap-x-4 gap-y-2 p-3 ${p.inUse ? "border-ink" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{p.name}</span>
                  {p.inUse ? <span className="pill-muted">In use</span> : null}
                </div>
                <div className="mt-1 font-mono text-xs leading-5 text-ink-3">
                  {!p.keyOn
                    ? <>No key yet. Add <span className="text-ink-2">{p.keyName}</span> in Vercel, then redeploy.</>
                    : p.balanceUsd === null ? "Key set. Could not read the balance just now." : `Key set. ${usd(p.balanceUsd)} left.`}
                </div>
                <div className="mt-1 font-mono text-xs text-ink-3">
                  Seedance 2.5 at 720p: {usdRate(ratePerSec(MODELS[0], "720p", p.key) ?? 0)} a second
                </div>
              </div>
              {!p.inUse && (
                <form action={genSetProvider}>
                  <input type="hidden" name="back" value={here} />
                  <input type="hidden" name="provider" value={p.key} />
                  <button className="btn-ghost btn-sm disabled:cursor-not-allowed disabled:opacity-40" disabled={!p.keyOn} title={p.keyOn ? undefined : `Set ${p.keyName} first`}>
                    Switch to {p.name}
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* ---------- per person ---------- */}
      <div>
        <div className="label">People · {d.onCount} switched on</div>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
          Only people on this list can see the generator, and only you can put someone on it. Biggest spender first.
          A cap is what one person may spend in a calendar month (UTC). A clip that would go over it is refused before it is sent, so a cap is never passed.
          Failed clips cost nothing and do not count.
        </p>
        <div className="mt-4 space-y-2">
          {d.rows.map((r, i) => (
            <div key={r.p.id} className={`card grid items-center gap-x-4 gap-y-3 p-3 lg:grid-cols-[1.5rem_minmax(0,1.1fr)_minmax(0,1.7fr)_auto] ${r.on ? "" : "opacity-60"}`}>
              <div className="num hidden font-mono text-xs text-ink-3 lg:block">{r.usd > 0 ? i + 1 : ""}</div>
              <Person p={r.p} />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="num font-mono text-sm">{usd(r.usd)}</span>
                  <span className="truncate font-mono text-xs text-ink-3">
                    {r.clips} {r.clips === 1 ? "clip" : "clips"} · {minutes(r.seconds)}{r.failed ? ` · ${r.failed} failed` : ""}{r.last ? ` · last ${fmtDay(r.last.slice(0, 10))}` : ""}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-line-2">
                  <div className="h-full rounded bg-ink" style={{ width: `${d.top > 0 && r.usd > 0 ? Math.max(1.5, (r.usd / d.top) * 100) : 0}%` }} />
                </div>
                <div className={`mt-1 font-mono text-xs ${r.cap !== null && r.month >= r.cap * 0.9 ? "text-amber" : "text-ink-3"}`}>
                  {r.cap === null
                    ? "Owner: no personal cap, only the ceiling"
                    : `${usd(r.month)} of ${usd(r.cap)} this month${r.ownCap === null ? " (default cap)" : ""}${r.on ? "" : " · paused"}`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 lg:w-[19.5rem] lg:justify-end">
                {r.hasRow ? (
                  <>
                    <form action={genSetCap} className="flex items-center gap-1.5">
                      <input type="hidden" name="user_id" value={r.p.id} /><input type="hidden" name="back" value={here} />
                      <span className="font-mono text-xs text-ink-3">$</span>
                      <input name="cap" inputMode="decimal" required defaultValue={r.ownCap ?? ""} placeholder={String(defaultCap)} aria-label={`Monthly cap for ${r.p.username}`} className="input num w-20 py-1.5 font-mono" />
                      <button className="btn-ghost btn-sm">Save cap</button>
                    </form>
                    <form action={genSetEnabled}>
                      <input type="hidden" name="user_id" value={r.p.id} /><input type="hidden" name="back" value={here} />
                      <input type="hidden" name="enabled" value={r.enabled ? "0" : "1"} />
                      <button className={`btn-sm w-24 ${r.enabled ? "btn-danger" : "btn-ghost"}`}>{r.enabled ? "Pause" : "Switch on"}</button>
                    </form>
                  </>
                ) : r.p.role === "owner" ? (
                  <form action={genGrant} className="flex items-center gap-1.5">
                    <input type="hidden" name="user_id" value={r.p.id} /><input type="hidden" name="back" value={here} />
                    <span className="font-mono text-xs text-ink-3">$</span>
                    <input name="cap" inputMode="decimal" required placeholder="no cap" aria-label="Give the owner a monthly cap" className="input num w-20 py-1.5 font-mono" />
                    <button className="btn-ghost btn-sm">Set a cap</button>
                  </form>
                ) : (
                  <form action={genGrant} className="flex items-center gap-1.5">
                    <input type="hidden" name="user_id" value={r.p.id} /><input type="hidden" name="back" value={here} />
                    <span className="font-mono text-xs text-ink-3">$</span>
                    <input name="cap" inputMode="decimal" required placeholder="cap" aria-label={`Monthly cap for ${r.p.username}`} className="input num w-20 py-1.5 font-mono" />
                    <button className="btn-ghost btn-sm">Switch on</button>
                  </form>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ---------- letting people in ---------- */}
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <div className="label">Switch someone on</div>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            For people who already sign in to the tracker. {d.offCount} of them are not switched on, and none of them can see the generator. Search by name, type what they may spend a month, switch them on.
          </p>
          <form method="get" className="mt-4 flex gap-2">
            {period.key !== "month" && <input type="hidden" name="period" value={period.key} />}
            <input name="q" defaultValue={d.q} placeholder="Name or Discord name" className="input" aria-label="Search people" />
            <button className="btn-ghost">Search</button>
          </form>
          <div className="mt-3 space-y-2">
            {d.q && d.candidates.length === 0 && <div className="font-mono text-xs text-ink-3">Nobody by that name is waiting to be switched on.</div>}
            {d.candidates.map((p) => (
              <div key={p.id} className="card flex items-center justify-between gap-3 p-3">
                <Person p={p} />
                <form action={genGrant} className="flex shrink-0 items-center gap-1.5">
                  <input type="hidden" name="user_id" value={p.id} />
                  <input type="hidden" name="back" value={`${here}${here.includes("?") ? "&" : "?"}q=${encodeURIComponent(d.q)}`} />
                  <span className="font-mono text-xs text-ink-3">$</span>
                  <input name="cap" inputMode="decimal" required placeholder="cap" aria-label={`Monthly cap for ${p.username}`} className="input num w-20 py-1.5 font-mono" />
                  <button className="btn-primary btn-sm">Switch on</button>
                </form>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="label">Invite links</div>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            For sending to a group. Whoever opens the link and signs in with Discord is switched on, with the link&apos;s cap. Anyone holding a live link can get in and spend up to that cap, so give it a maximum number of uses and switch it off when everyone is in.
          </p>
          <div className="mt-4 space-y-3">
            {d.invites.map((i) => {
              const state = !i.active ? "off" : i.expires_at && Date.parse(i.expires_at) <= d.now ? "expired" : i.max_uses !== null && i.uses >= i.max_uses ? "full" : "active";
              const url = `${d.origin}/join/generate/${i.code}`;
              return (
                <div key={i.id} className={`rounded-lg border border-line bg-panel-2 p-4 ${state === "active" ? "" : "opacity-60"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{i.name}</span>
                    <span className={state === "active" ? "pill-live" : "pill-muted"}>{state}</span>
                    <span className="ml-auto font-mono text-xs text-ink-3">
                      used {i.uses}{i.max_uses !== null ? ` of ${i.max_uses}` : " · no limit"} · {i.cap_usd === null ? `${usd(defaultCap)} cap (default)` : `${usd(i.cap_usd)} cap`}
                      {i.expires_at ? ` · expires ${fmtDay(i.expires_at.slice(0, 10))}` : ""}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1 basis-56 truncate rounded-lg bg-bg px-3 py-2 font-mono text-xs text-ink-2">{url}</div>
                    {state === "active" && <CopyButton text={url} label="Copy" small />}
                    <form action={genSetInviteActive}>
                      <input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={here} />
                      <input type="hidden" name="active" value={i.active ? "0" : "1"} />
                      <button className="btn-ghost btn-sm">{i.active ? "Switch off" : "Switch on"}</button>
                    </form>
                  </div>
                </div>
              );
            })}
            <form action={genCreateInvite} className="grid grid-cols-2 gap-2 rounded-lg border border-dashed border-line-2 p-4">
              <input type="hidden" name="back" value={here} />
              <input name="name" maxLength={80} placeholder="Name, e.g. Serene creators" className="input col-span-2" aria-label="Invite link name" />
              <input name="cap" inputMode="decimal" required placeholder="Cap per person in $" className="input" aria-label="Monthly cap for people who join with this link" />
              <input name="max_uses" type="number" min={1} required placeholder="Max uses" className="input" aria-label="Maximum uses" />
              <select name="expires_days" className="select" defaultValue="7" aria-label="Expiry">
                <option value="1">Expires in 1 day</option><option value="7">Expires in 7 days</option><option value="30">Expires in 30 days</option><option value="">Never expires</option>
              </select>
              <button className="btn-primary">New invite link</button>
            </form>
          </div>
        </div>
      </div>

      {/* ---------- limits and models ---------- */}
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <div className="label">Monthly limits</div>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            The default cap is what someone gets if they are ever switched on without a cap of their own. It is kept at one cent, less than the cheapest clip, so nobody can spend by accident.
            The provider balance is the last line of defence: it is prepaid, so it cannot go below zero.
          </p>
          <form action={genSaveSettings} className="card mt-4 space-y-3 p-4">
            <input type="hidden" name="back" value={here} />
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-2">Default cap per person, $ a month</span>
              <input name="default_cap" inputMode="decimal" defaultValue={defaultCap} className="input num w-28 py-1.5 font-mono" />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-2">Ceiling for everyone together, $ a month</span>
              <input name="ceiling" inputMode="decimal" defaultValue={ceiling} className="input num w-28 py-1.5 font-mono" />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-2">Clips one person can have rendering at once</span>
              <input name="max_running" type="number" min={1} max={20} defaultValue={d.maxRunning} className="input num w-28 py-1.5 font-mono" />
            </label>
            <button className="btn-primary">Save limits</button>
          </form>
        </div>

        <div>
          <div className="label">By model · {period.label.toLowerCase()}</div>
          <div className="card mt-4 divide-y divide-line">
            {d.byModel.length === 0 && <div className="p-4 font-mono text-xs text-ink-3">No clips in this period.</div>}
            {d.byModel.map((m) => (
              <div key={m.model} className="flex items-baseline gap-2 p-4 text-sm">
                <span className="font-medium">{modelName(m.model)}</span>
                <span className="font-mono text-xs text-ink-3">{num(m.clips)} clips · {minutes(m.seconds)}</span>
                <span className="leader" />
                <span className="num font-mono">{usd(m.usd)}</span>
                <span className="num w-20 text-right font-mono text-xs text-ink-3">{m.seconds > 0 ? `${usdRate(m.usd / m.seconds)}/s` : ""}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ---------- what is being made ---------- */}
      <div>
        <div className="label">Latest clips from everyone</div>
        {d.recent.length === 0
          ? <div className="card mt-4 p-5 font-mono text-xs text-ink-3">Nothing has been generated yet.</div>
          : (
            <div className="mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {d.recent.map(({ job, owner: name }) => <JobCard key={job.id} job={job} now={d.now} owner={name} />)}
            </div>
          )}
      </div>
    </div>
  );
}
