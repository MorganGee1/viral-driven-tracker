import type { Link as TLink, Profile } from "@/lib/data";
import { setLinkArchived, setTag, updateLink } from "@/lib/actions";
import { CopyButton } from "@/components/app/CopyButton";
import { PLACEMENTS, accountLabel, fmtDay, money, num, type Totals } from "@/lib/util";

/** One tracking link: who, where, the address to copy, its numbers and the few things that can be changed. */
export function LinkRow({ link, url, plainUrl, deepWaiting, plainOnly, pageName, totals, cur, owner, team, back, fresh }: {
  link: TLink; url: string; pageName: string | null; totals: Totals; cur: string;
  owner?: Profile; team: boolean; back: string; fresh?: boolean;
  /** Set when `url` is a deep link: the plain Amazon address, kept as a fallback. */
  plainUrl?: string;
  /** The product uses deep links but this link's one has not been made yet. */
  deepWaiting?: boolean;
  /** The product uses deep links, but this link's platform (TikTok) cannot: the plain link is the one to post. */
  plainOnly?: boolean;
}) {
  const archived = !!link.archived_at;
  return (
    <div className={`card min-w-0 p-4 sm:p-5 ${fresh ? "border-up/60" : ""} ${archived ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{link.name}</span>
            {link.amazon_tag ? <span className="pill-live">Tracked</span> : <span className="pill border-amber/40 text-amber">Not tracked yet</span>}
            {plainUrl && <span className="pill-muted">Opens the Amazon app</span>}
            {archived && <span className="pill-muted">Archived</span>}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-ink-3">
            {team && <span className="text-ink-2">{owner?.username ?? "Unknown"}{owner?.discord_username ? ` · @${owner.discord_username}` : ""}</span>}
            <span>{accountLabel(link.platform, link.account)}</span>
            <span>{PLACEMENTS[link.placement]}</span>
            {pageName && <span>{pageName}</span>}
            <span>made {fmtDay(link.created_at.slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}</span>
            {team && <span className="font-mono text-xs leading-5">ID {link.short_id}</span>}
          </div>
          {link.note && <div className="mt-2 text-xs text-ink-2">{link.note}</div>}
        </div>
        <div className="flex flex-1 basis-52 items-center justify-between gap-4 sm:flex-none sm:basis-auto">
          <div className="sm:text-right">
            <div className="num text-lg font-medium">{money(totals.sales, cur)}</div>
            <div className="num text-[13px] text-ink-3">{num(totals.purchases)} {totals.purchases === 1 ? "purchase" : "purchases"}, {num(totals.clicks)} clicks</div>
          </div>
          <CopyButton text={url} />
        </div>
      </div>
      <div className="mt-3 truncate rounded-lg bg-bg px-3 py-2.5 font-mono text-xs text-ink-2" title={url}>{url}</div>
      {plainUrl && (
        <div className="mt-2 flex items-center gap-3 num text-[13px] text-ink-3">
          <span className="min-w-0 flex-1 truncate" title={plainUrl}>Plain Amazon link: {plainUrl}</span>
          <CopyButton text={plainUrl} label="Copy plain" small quiet />
        </div>
      )}
      {deepWaiting && <p className="mt-2 text-[13px] text-ink-3">The app-opening link for this one is still being made. The link above works in the meantime.</p>}
      {plainOnly && <p className="mt-2 text-[13px] text-ink-3">TikTok links are always the plain Amazon link. This is the one to post.</p>}
      <details className="mt-2">
        <summary className="cursor-pointer select-none text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline">{team ? "Rename, tag or archive" : "Rename or archive"}</summary>
        <div className="mt-3 space-y-3">
          <form action={updateLink} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input type="hidden" name="id" value={link.id} /><input type="hidden" name="product_id" value={link.product_id} /><input type="hidden" name="back" value={back} />
            <input name="name" required maxLength={80} defaultValue={link.name} className="input" aria-label="Link name" />
            <input name="note" maxLength={300} defaultValue={link.note ?? ""} placeholder="Note" className="input" aria-label="Note" />
            <button className="btn-ghost">Save</button>
          </form>
          {team && (
            <form action={setTag} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
              <input type="hidden" name="id" value={link.id} /><input type="hidden" name="product_id" value={link.product_id} /><input type="hidden" name="back" value={back} />
              <input name="tag" defaultValue={link.amazon_tag ?? ""} placeholder="Amazon Attribution tag, or paste the whole tagged address" className="input font-mono text-xs" aria-label="Amazon Attribution tag" />
              <button className="btn-ghost">Save tag</button>
            </form>
          )}
          <form action={setLinkArchived}>
            <input type="hidden" name="id" value={link.id} /><input type="hidden" name="product_id" value={link.product_id} /><input type="hidden" name="back" value={back} />
            <input type="hidden" name="archived" value={archived ? "0" : "1"} />
            <button className={archived ? "btn-ghost" : "btn-danger"}>{archived ? "Restore link" : "Archive link"}</button>
            {!archived && <span className="ml-3 text-[13px] text-ink-3">Archiving hides it. It is never deleted, so past sales stay in the reports.</span>}
          </form>
        </div>
      </details>
    </div>
  );
}
