import type { Invite } from "@/lib/data";
import { createInvite, setInviteActive } from "@/lib/actions";
import { CopyButton } from "@/components/app/CopyButton";
import { fmtDay } from "@/lib/util";

/**
 * Invite links: for a brand (creators) or for the team. Copy one, make a new one, switch one off.
 * `create` is off for the older one-product links, which can still be copied and switched off.
 */
export function InvitePanel({ invites, origin, back, role, brandId, canManage = true, create = true, tag }: {
  invites: Invite[]; origin: string; back: string; role: "creator" | "team"; brandId?: string; canManage?: boolean; create?: boolean;
  /** an extra word per link, e.g. the product an older link was made for */
  tag?: (i: Invite) => string | null;
}) {
  const now = Date.now();
  const state = (i: Invite) =>
    !i.active ? "Off" : i.expires_at && Date.parse(i.expires_at) <= now ? "Expired" : i.max_uses !== null && i.uses >= i.max_uses ? "Used up" : "Active";
  return (
    <div className="space-y-3">
      {invites.length === 0 && create && <p className="text-sm text-ink-3">No invite links yet. Make one below.</p>}
      {invites.map((i) => {
        const url = `${origin}/join/${i.code}`;
        const st = state(i);
        const extra = tag?.(i);
        return (
          <div key={i.id} className={`rounded-xl border border-line bg-panel-2 p-4 ${st === "Active" ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{i.name}</span>
              <span className={st === "Active" ? "pill-live" : "pill-muted"}>{st}</span>
              {extra && <span className="pill-muted">{extra}</span>}
              <span className="ml-auto text-[13px] text-ink-3">
                used {i.uses}{i.max_uses !== null ? ` of ${i.max_uses}` : " times"}, {i.expires_at ? `expires ${fmtDay(i.expires_at.slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}` : "never expires"}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-56 truncate rounded-lg bg-bg px-3 py-2.5 font-mono text-xs text-ink-2">{url}</div>
              {st === "Active" && <CopyButton text={url} label="Copy link" small />}
              {canManage && (
                <form action={setInviteActive}>
                  <input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={back} />
                  <input type="hidden" name="active" value={i.active ? "0" : "1"} />
                  <button className="btn-ghost btn-sm">{i.active ? "Switch off" : "Switch on"}</button>
                </form>
              )}
            </div>
          </div>
        );
      })}
      {canManage && create && (
        <form action={createInvite} className="grid grid-cols-1 gap-2 rounded-xl border border-dashed border-line-2 p-4 sm:grid-cols-[1fr_170px_120px_auto]">
          <input type="hidden" name="role" value={role} /><input type="hidden" name="back" value={back} />
          {brandId && <input type="hidden" name="brand_id" value={brandId} />}
          <input name="name" maxLength={80} placeholder={role === "team" ? "Name, e.g. Staff invite" : "Name, e.g. Discord announcement"} className="input" aria-label="Invite link name" />
          <select name="expires_days" className="select" defaultValue="" aria-label="Expiry">
            <option value="">Never expires</option>
            <option value="1">Expires in 1 day</option>
            <option value="7">Expires in 7 days</option>
            <option value="30">Expires in 30 days</option>
          </select>
          <input name="max_uses" type="number" min={1} placeholder="Max uses" className="input" aria-label="Maximum uses (optional)" />
          <button className="btn-primary">New invite link</button>
        </form>
      )}
    </div>
  );
}
