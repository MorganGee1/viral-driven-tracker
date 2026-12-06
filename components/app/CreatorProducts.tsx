import Link from "next/link";
import { joinProduct } from "@/lib/actions";
import type { CatalogItem } from "@/lib/data";
import { initials, money, num, type Totals } from "@/lib/util";

/**
 * A brand's products as a creator sees them. The ones they promote show what their links sold and lead to
 * their links. The rest have one button: press it and they are in, no approval.
 */
export function CreatorProducts({ items, totals, liveLinks, cur, back }: {
  items: CatalogItem[];
  totals: Map<string, Totals>;      // per product, for the dates on the page: the creator's own links only
  liveLinks: Map<string, number>;   // per product: how many live links the creator has
  cur: string;
  back: string;
}) {
  const mine = items.filter((i) => i.joined).sort((a, b) => (totals.get(b.product_id)?.sales ?? 0) - (totals.get(a.product_id)?.sales ?? 0) || a.name.localeCompare(b.name));
  const rest = items.filter((i) => !i.joined);
  if (!items.length) return <p className="card p-5 text-sm text-ink-2">This brand has no live products yet. Your manager adds them, and they show up here.</p>;
  return (
    <ul className="card divide-y divide-line overflow-hidden">
      {mine.map((i) => {
        const t = totals.get(i.product_id);
        const n = liveLinks.get(i.product_id) ?? 0;
        return (
          <li key={i.product_id}>
            <Link href={`/app/products/${i.product_id}`} className="flex items-center gap-4 px-4 py-4 transition-colors hover:bg-panel-2 sm:px-5">
              <span className="tile h-11 w-11">{initials(i.name)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-medium">{i.name}</span>
                {n === 0 ? <span className="block truncate text-[13px] text-ink-3">No links yet</span> : (
                  <>
                    {/* a phone has no room for the sales column, so the amount leads this line instead */}
                    <span className="block truncate text-[13px] text-ink-3 sm:hidden"><span className="num text-ink-2">{money(t?.sales ?? 0, cur)}</span> from {num(n)} {n === 1 ? "link" : "links"}</span>
                    <span className="hidden truncate text-[13px] text-ink-3 sm:block">{num(n)} {n === 1 ? "link" : "links"}, {num(t?.purchases ?? 0)} {t?.purchases === 1 ? "purchase" : "purchases"}, {num(t?.clicks ?? 0)} clicks</span>
                  </>
                )}
              </span>
              <span className="num hidden text-right text-lg font-medium sm:block">{money(t?.sales ?? 0, cur)}</span>
              <span className={n === 0 ? "btn-primary btn-sm" : "btn-ghost btn-sm"}>Get links</span>
            </Link>
          </li>
        );
      })}
      {rest.map((i) => (
        <li key={i.product_id} className="flex items-center gap-4 px-4 py-4 sm:px-5">
          <span className="tile h-11 w-11 border border-dashed border-line-2 bg-transparent text-ink-2">{initials(i.name)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-medium">{i.name}</span>
            <span className="block truncate text-[13px] text-ink-3">Not promoting yet</span>
          </span>
          <form action={joinProduct}>
            <input type="hidden" name="product_id" value={i.product_id} />
            <input type="hidden" name="back" value={back} />
            <button className="btn-primary btn-sm">Promote this</button>
          </form>
        </li>
      ))}
    </ul>
  );
}
