import Link from "next/link";
import type { ReactNode } from "react";
import type { CreatorRow, Overview, SourceRow } from "@/lib/overview";
import { SplitBar } from "@/components/app/Charts";
import { Hero, StatStrip, trendStats } from "@/components/app/Hero";
import type { Trend } from "@/lib/trend";
import { conversion, money, num, share } from "@/lib/util";

/**
 * The team's Overview for one product, laid out to answer three questions in order:
 * how much was sold, where it came from, and who sold it.
 *
 * Colour rule: the page is graphite and chalk. Green and red only ever mean "up" and "down"
 * against the dates before, and the chart behind the figure takes that colour.
 */

// The creator share bar runs from white to faint, biggest seller first, so order alone tells them apart.
const SHADES = ["bg-ink", "bg-ink/65", "bg-ink/45", "bg-ink/30", "bg-ink/20", "bg-ink/10"];
const SHOWN = 8;

export type OverviewProps = {
  productId: string;
  cur: string;
  label: string;                   // "Sales, last 30 days"
  trend: Trend;                    // the figure, its comparison and the chart behind it
  through: string | null;
  chosen: { id: string; name: string } | null;
  keep: string;                    // the date filters as a query string, so links keep the dates
  o: Overview;
  filters: ReactNode;
};

const th = "pb-2 pl-4 text-right align-bottom text-[13px] font-normal text-ink-3 whitespace-nowrap";
const td = "num py-3 pl-4 text-right text-sm whitespace-nowrap";
const tdTop = "num pt-3 pl-4 text-right text-sm whitespace-nowrap";
const quiet = (v: number) => (v > 0 ? "text-ink" : "text-ink-3");

/** One breakdown (by placement, or by platform): a line of numbers per row, with its share drawn underneath. */
function SourceTable({ title, rows, cur, basis, whole }: { title: string; rows: SourceRow[]; cur: string; basis: "sales" | "clicks"; whole: number }) {
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th scope="col" className="pb-2 text-left align-bottom text-[13px] font-normal text-ink-3">{title}</th>
          <th scope="col" className={th}>Sales</th>
          <th scope="col" className={`${th} hidden sm:table-cell`}>Purchases</th>
          <th scope="col" className={th}>Clicks</th>
          <th scope="col" className={`${th} hidden sm:table-cell`}>Conversion</th>
        </tr>
      </thead>
      {rows.map((r) => {
        const mine = basis === "sales" ? r.t.sales : r.t.clicks;
        const part = whole > 0 ? mine / whole : 0;
        const live = r.t.sales > 0 || r.t.clicks > 0;
        return (
          <tbody key={r.key} className="border-t border-line">
            <tr>
              <th scope="row" className="pt-3 text-left font-normal">
                <span className={live ? "text-ink" : "text-ink-2"}>{r.label}</span>
                <span className="ml-2 whitespace-nowrap text-xs text-ink-3">{num(r.links)} {r.links === 1 ? "link" : "links"}</span>
              </th>
              <td className={`${tdTop} ${quiet(r.t.sales)}`}>{money(r.t.sales, cur)}</td>
              <td className={`${tdTop} hidden sm:table-cell ${quiet(r.t.purchases)}`}>{num(r.t.purchases)}</td>
              <td className={`${tdTop} ${quiet(r.t.clicks)}`}>{num(r.t.clicks)}</td>
              <td className={`${tdTop} hidden sm:table-cell ${quiet(r.t.purchases)}`}>{conversion(r.t.purchases, r.t.clicks)}</td>
            </tr>
            <tr>
              <td colSpan={5} className="pb-3 pt-2">
                <div className="flex items-center gap-3" title={`${share(mine, whole)} of ${basis}`}>
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
                    <div className={`h-full rounded-full ${live ? "bg-ink" : ""}`} style={{ width: `${part * 100}%` }} />
                  </div>
                  <span className="num w-9 shrink-0 text-right text-[13px] text-ink-3">{whole > 0 ? `${Math.round(part * 100)}%` : ""}</span>
                </div>
              </td>
            </tr>
          </tbody>
        );
      })}
    </table>
  );
}

export function OverviewView({ productId, cur, label, trend, through, chosen, keep, o, filters }: OverviewProps) {
  const t = o.total;
  const href = (path: string, extra = "") => `/app/products/${productId}${path}${[keep, extra].filter(Boolean).length ? `?${[keep, extra].filter(Boolean).join("&")}` : ""}`;
  const shown = o.creators.slice(0, SHOWN);
  const more = o.creators.slice(SHOWN);
  const moreSales = more.reduce((s, c) => s + c.t.sales, 0);
  const tail = o.creators.slice(5).reduce((s, c) => s + c.t.sales, 0);
  const parts = [
    ...o.creators.slice(0, 5).filter((c) => c.t.sales > 0).map((c, i) => ({ key: c.id, value: c.t.sales, color: SHADES[i], title: `${c.name}: ${money(c.t.sales, cur)}` })),
    ...(tail > 0 ? [{ key: "rest", value: tail, color: SHADES[5], title: `Everyone else: ${money(tail, cur)}` }] : []),
  ];
  // where it came from: bars show share of sales; before the first sale they fall back to share of clicks
  const basis: "sales" | "clicks" = t.sales > 0 ? "sales" : "clicks";
  const whole = basis === "sales" ? t.sales : t.clicks;

  return (
    <div className="space-y-8">
      {/* ---------- how much ---------- */}
      <Hero label={label} cur={cur} trend={trend} through={through} filters={filters}
        note={<>
          {chosen
            ? <>From {num(o.liveLinks)} {o.liveLinks === 1 ? "link" : "links"}.</>
            : <>From {num(o.creatorCount)} {o.creatorCount === 1 ? "creator" : "creators"} and {num(o.liveLinks)} {o.liveLinks === 1 ? "link" : "links"}.</>}
          {" "}Sales include brand halo.
          {chosen && <>{" "}<Link href={href("")} className="text-ink-2 underline underline-offset-4 hover:text-ink">Show every creator</Link></>}
        </>} />
      <StatStrip stats={trendStats(trend, cur, { bonus: true })} />

      {/* ---------- where it came from ---------- */}
      <section className="card p-5 sm:p-6" aria-labelledby="ov-where">
        <h2 id="ov-where" className="text-xl font-medium">Where the sales came from</h2>
        <p className="mt-1 text-sm text-ink-3">
          Every link is made for one spot on one platform. These are the totals for each{chosen ? `, for ${chosen.name}'s links` : ""}.
        </p>
        {o.placements.length === 0 ? (
          <p className="mt-6 text-sm text-ink-2">No links yet. Invite creators from the Creators tab and each one makes their own.</p>
        ) : (
          <>
            <div className="mt-6 grid items-start gap-x-14 gap-y-8 lg:grid-cols-2">
              <SourceTable title="Placement" rows={o.placements} cur={cur} basis={basis} whole={whole} />
              <SourceTable title="Platform" rows={o.platforms} cur={cur} basis={basis} whole={whole} />
            </div>
            {whole > 0 && <p className="mt-5 text-xs text-ink-3">The bar under each one is its share of {basis}.</p>}
          </>
        )}
      </section>

      {/* ---------- who sold it ---------- */}
      <section className="card p-5 sm:p-6" aria-labelledby="ov-who">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="ov-who" className="text-xl font-medium">Who sold it</h2>
          <Link href={href("/creators")} className="btn-ghost btn-sm">All {num(o.creatorCount)} creators</Link>
        </div>
        {o.creators.length === 0 ? (
          <p className="mt-4 text-sm text-ink-2">No clicks or sales in these dates yet.</p>
        ) : (
          <>
            {parts.length > 0 && <div className="mt-5"><SplitBar parts={parts} className="h-2 rounded-full" /></div>}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[34rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="w-8 min-w-8 pb-2 text-left align-bottom text-[13px] font-normal text-ink-3"><span className="sr-only">Rank</span></th>
                    <th scope="col" className="pb-2 text-left align-bottom text-[13px] font-normal text-ink-3">Creator</th>
                    <th scope="col" className={th}>Sales</th>
                    <th scope="col" className={th}>Share</th>
                    <th scope="col" className={th}>Purchases</th>
                    <th scope="col" className={th}>Clicks</th>
                    <th scope="col" className={th}>Conversion</th>
                    <th scope="col" className="hidden pb-2 pl-8 text-left align-bottom text-[13px] font-normal text-ink-3 md:table-cell">Best link</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c, i) => <CreatorLine key={c.id} c={c} i={i} cur={cur} allSales={o.allSales} on={chosen?.id === c.id} href={href("", `creator=${c.id}`)} />)}
                </tbody>
              </table>
            </div>
            {(more.length > 0 || o.quietCreators > 0) && (
              <p className="mt-4 text-sm text-ink-3">
                {more.length > 0 && (moreSales > 0
                  ? <>{num(more.length)} more {more.length === 1 ? "creator" : "creators"} brought in {money(moreSales, cur)}{more.length === 1 ? "" : " between them"}. </>
                  : <>{num(more.length)} more {more.length === 1 ? "creator" : "creators"} had clicks but no sales. </>)}
                {o.quietCreators > 0 && <>{num(o.quietCreators)} {o.quietCreators === 1 ? "creator has" : "creators have"} had no clicks in these dates.</>}
              </p>
            )}
          </>
        )}
      </section>

      {/* ---------- which links ---------- */}
      <section className="card p-5 sm:p-6" aria-labelledby="ov-links">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="ov-links" className="text-xl font-medium">The links that brought it in</h2>
          <Link href={href("/links")} className="btn-ghost btn-sm">All links</Link>
        </div>
        {o.topLinks.length === 0 ? (
          <p className="mt-4 text-sm text-ink-2">No link has had a click in these dates yet.</p>
        ) : (
          <>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[34rem] border-collapse text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="w-8 min-w-8 pb-2 text-left align-bottom text-[13px] font-normal text-ink-3"><span className="sr-only">Rank</span></th>
                    <th scope="col" className="pb-2 text-left align-bottom text-[13px] font-normal text-ink-3">Creator</th>
                    <th scope="col" className="pb-2 pl-4 text-left align-bottom text-[13px] font-normal text-ink-3">Account</th>
                    <th scope="col" className="pb-2 pl-4 text-left align-bottom text-[13px] font-normal text-ink-3">Placement</th>
                    <th scope="col" className={th}>Sales</th>
                    <th scope="col" className={th}>Purchases</th>
                    <th scope="col" className={th}>Clicks</th>
                    <th scope="col" className={th}>Conversion</th>
                  </tr>
                </thead>
                <tbody>
                  {o.topLinks.map((l, i) => (
                    <tr key={l.id} className="border-t border-line">
                      <td className="num min-w-8 py-3 pr-2 text-[13px] text-ink-3">{i + 1}</td>
                      <th scope="row" className="max-w-40 truncate py-2.5 text-left font-normal">{l.creator}</th>
                      <td className="max-w-52 truncate py-2.5 pl-4 text-ink-2">{l.account}</td>
                      <td className="whitespace-nowrap py-2.5 pl-4 text-ink-2">{l.placement}{l.archived && <span className="ml-2 text-xs text-ink-3">archived</span>}</td>
                      <td className={`${td} ${quiet(l.t.sales)}`}>{money(l.t.sales, cur)}</td>
                      <td className={`${td} ${quiet(l.t.purchases)}`}>{num(l.t.purchases)}</td>
                      <td className={`${td} ${quiet(l.t.clicks)}`}>{num(l.t.clicks)}</td>
                      <td className={`${td} ${quiet(l.t.purchases)}`}>{conversion(l.t.purchases, l.t.clicks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {o.activeLinks > o.topLinks.length && (
              <p className="mt-4 text-sm text-ink-3">{num(o.activeLinks - o.topLinks.length)} more {o.activeLinks - o.topLinks.length === 1 ? "link" : "links"} had clicks or sales. Earnings lists every one.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function CreatorLine({ c, i, cur, allSales, on, href }: { c: CreatorRow; i: number; cur: string; allSales: number; on: boolean; href: string }) {
  return (
    <tr className={`border-t border-line ${on ? "bg-panel-2" : ""}`}>
      <td className="num min-w-8 py-3 pr-2 text-[13px] text-ink-3">{i + 1}</td>
      <th scope="row" className="py-2.5 text-left font-normal">
        <span className="flex items-center gap-2.5">
          <span className={`h-2 w-2 shrink-0 rounded-sm ${c.t.sales > 0 && i < 5 ? SHADES[i] : "bg-transparent"}`} aria-hidden="true" />
          <Link href={href} className="max-w-48 truncate underline-offset-4 hover:underline" title={`Show only ${c.name}`}>{c.name}</Link>
        </span>
      </th>
      <td className={`${td} ${quiet(c.t.sales)}`}>{money(c.t.sales, cur)}</td>
      <td className={`${td} text-ink-3`}>{c.t.sales > 0 ? share(c.t.sales, allSales) : ""}</td>
      <td className={`${td} ${quiet(c.t.purchases)}`}>{num(c.t.purchases)}</td>
      <td className={`${td} ${quiet(c.t.clicks)}`}>{num(c.t.clicks)}</td>
      <td className={`${td} ${quiet(c.t.purchases)}`}>{conversion(c.t.purchases, c.t.clicks)}</td>
      <td className="hidden max-w-52 truncate py-2.5 pl-8 text-ink-2 md:table-cell">{c.best ?? ""}</td>
    </tr>
  );
}
