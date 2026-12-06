import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { brandsReady, getAllMemberships, getBrand, getBrandMembers, getInvites, getLinkTotals, getLinks, getMe, getNav, getProfilesByIds } from "@/lib/data";
import { getOrigin } from "@/lib/origin";
import { AutoForm } from "@/components/app/AutoForm";
import { SplitBar } from "@/components/app/Charts";
import { Flash } from "@/components/app/Flash";
import { StatStrip } from "@/components/app/Hero";
import { InvitePanel } from "@/components/app/InvitePanel";
import { Page, SectionHead } from "@/components/app/Page";
import { PeriodSelect } from "@/components/app/PeriodSelect";
import {
  PLACEMENTS, PLACEMENT_COLOR, PLACEMENT_KEYS, accountLabel, conversion, currencyFor, isTeamRole, money, moneyParts, num, resolvePeriod, salesLabel, share,
  type Placement,
} from "@/lib/util";

type SP = { period?: string; product?: string; q?: string; ok?: string; error?: string; invite?: string };

/** Every creator in the brand, across all its products, and the invite links that bring them in. */
export default async function BrandCreators({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = (await getMe())!;
  if (!isTeamRole(me.role)) redirect(`/app/brands/${id}`);
  const brand = await getBrand(id);
  if (!brand) notFound();
  const cur = currencyFor(brand.marketplace);
  const period = resolvePeriod({ period: sp.period });
  const products = (await getNav()).products.filter((p) => p.brand_id === id);
  const productName = new Map(products.map((p) => [p.id, p.name]));
  const chosen = sp.product && productName.has(sp.product) ? sp.product : null;
  const [ready, allLinks, totals, allTime, members, memberships, invites, origin] = await Promise.all([
    brandsReady(),
    getLinks({ brand: id }),
    getLinkTotals({ brand: id, from: period.from, to: period.to }),
    period.key === "all" ? Promise.resolve(null) : getLinkTotals({ brand: id, from: null, to: null }),
    getBrandMembers(id),
    getAllMemberships(),
    getInvites({ role: "creator" }),
    getOrigin(),
  ]);
  const ever = allTime ?? totals;
  const links = chosen ? allLinks.filter((l) => l.product_id === chosen) : allLinks;
  const picked = memberships.filter((m) => productName.has(m.product_id) && (!chosen || m.product_id === chosen));
  // everyone in the brand, or with one product chosen, everyone who picked it or has a link for it
  const ids = [...new Set([...(chosen ? [] : members.map((m) => m.creator_id)), ...picked.map((m) => m.creator_id), ...links.map((l) => l.owner_id)])];
  const profiles = await getProfilesByIds(ids);

  const rows = ids.map((cid) => {
    const mine = links.filter((l) => l.owner_id === cid);
    const by = Object.fromEntries(PLACEMENT_KEYS.map((k) => [k, { sales: 0, purchases: 0 }])) as Record<Placement, { sales: number; purchases: number }>;
    const byProduct = new Map<string, number>();
    let sales = 0, purchases = 0, clicks = 0, everSales = 0;
    for (const l of mine) {
      const t = totals.get(l.id);
      if (t) {
        sales += t.sales; purchases += t.purchases; clicks += t.clicks;
        by[l.placement].sales += t.sales; by[l.placement].purchases += t.purchases;
        byProduct.set(l.product_id, (byProduct.get(l.product_id) ?? 0) + t.sales);
      }
      everSales += ever.get(l.id)?.sales ?? 0;
    }
    const promotes = [...new Set(picked.filter((m) => m.creator_id === cid).map((m) => m.product_id))];
    const accounts = [...new Set(mine.filter((l) => !l.archived_at).map((l) => accountLabel(l.platform, l.account)))];
    return { cid, p: profiles.get(cid), sales, purchases, clicks, everSales, by, byProduct, promotes, accounts, linkCount: mine.filter((l) => !l.archived_at).length };
  });
  const q = sp.q?.trim().toLowerCase();
  const shown = rows
    .filter((r) => !q || `${r.p?.username ?? ""} ${r.p?.discord_username ?? ""}`.toLowerCase().includes(q))
    .sort((a, b) => b.sales - a.sales || b.purchases - a.purchases || (a.p?.username ?? "").localeCompare(b.p?.username ?? ""));
  const selling = shown.filter((r) => r.sales > 0 || r.purchases > 0);
  const quiet = shown.filter((r) => !(r.sales > 0 || r.purchases > 0));
  const total = rows.reduce((s, r) => s + r.sales, 0);
  const purchases = rows.reduce((s, r) => s + r.purchases, 0);
  const clicks = rows.reduce((s, r) => s + r.clicks, 0);
  const liveLinks = links.filter((l) => !l.archived_at).length;
  const withSales = rows.filter((r) => r.sales > 0).length;
  const back = `/app/brands/${id}/creators`;
  const brandInvites = invites.filter((i) => i.brand_id === id);
  const oldInvites = invites.filter((i) => !i.brand_id && i.product_id && productName.has(i.product_id) && i.active);
  const activeInvites = brandInvites.filter((i) => i.active).length;
  const m = moneyParts(total, cur);
  const grid = "md:grid-cols-[minmax(0,1.4fr)_120px_90px_80px_minmax(110px,1fr)_110px]";

  return (
    <Page className="space-y-6">
      <Flash ok={sp.ok} error={sp.error} />
      <SectionHead title="Creators" note={`Everyone in ${brand.name}, across ${num(products.filter((p) => p.status === "active").length)} live products. Each creator's products are added up.`} />

      <details className="card p-5" open={(ready && brandInvites.length === 0) || !!sp.ok || sp.invite === "1"}>
        <summary className="flex cursor-pointer select-none flex-wrap items-center gap-x-4 gap-y-2">
          <span className="btn-primary">Invite creators</span>
          <span className="text-sm text-ink-3">
            {activeInvites === 0 ? "No active invite link." : `${num(activeInvites)} active invite ${activeInvites === 1 ? "link" : "links"}.`} Whoever opens one signs in with Discord, joins {brand.name} and picks the products they want.
          </span>
        </summary>
        {ready
          ? <div className="mt-4"><InvitePanel invites={brandInvites} origin={origin} back={back} role="creator" brandId={id} /></div>
          : <p className="mt-4 rounded-xl border border-amber/40 bg-amber/10 p-4 text-sm text-amber">
              One step before brand invite links can be made: run <span className="font-mono text-xs">supabase/2026-12-06-brand-membership.sql</span> in Supabase (SQL Editor, paste, Run). Until then the older one-product links below keep working exactly as before.
            </p>}
        {oldInvites.length > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-sm font-medium">Older links, made for one product</h3>
            <p className="mt-1 mb-3 text-sm text-ink-3">These still work. They let a creator into {brand.name} and add that one product for them. Switch them off once the new link is out.</p>
            <InvitePanel invites={oldInvites} origin={origin} back={back} role="creator" create={false} tag={(i) => productName.get(i.product_id ?? "") ?? null} />
          </div>
        )}
      </details>

      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[15px] text-ink-2">{salesLabel(period, chosen ? `${productName.get(chosen)} sales` : "Sales")}</div>
            <div className="figure mt-3 flex items-baseline whitespace-nowrap text-6xl sm:text-7xl">
              <span className="mr-[0.06em] text-[0.5em] text-ink-2">{m.symbol}</span>{m.whole}<span className="text-[0.42em] text-ink-2">.{m.fraction}</span>
            </div>
          </div>
          <AutoForm className="flex flex-wrap items-end gap-2">
            <PeriodSelect period={period} compact />
            <label className="block"><span className="sr-only">Product</span>
              <select name="product" defaultValue={chosen ?? ""} className="select min-w-44 py-1.5" title="Product">
                <option value="">All products</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "archived" ? " (archived)" : ""}</option>)}
              </select></label>
            <label className="block"><span className="sr-only">Search</span>
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Search creators" className="input w-44 py-1.5" /></label>
          </AutoForm>
        </div>
        <div className="mt-5">
          <StatStrip stats={[
            { label: "Purchases", value: num(purchases) },
            { label: "Clicks", value: num(clicks) },
            { label: "Conversion", value: conversion(purchases, clicks) },
            { label: "Creators", value: num(ids.length), sub: `${num(withSales)} with sales` },
            { label: "Live links", value: num(liveLinks) },
          ]} />
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className={`hidden gap-4 border-b border-line px-5 py-3 text-[13px] text-ink-3 md:grid ${grid}`}>
          <span>Creator</span><span className="text-right">Sales</span><span className="text-right">Purchases</span><span className="text-right">Clicks</span>
          <span>Where from</span><span className="text-right">All time</span>
        </div>
        {selling.length === 0 && <div className="px-5 py-6 text-sm text-ink-2">{q ? "No creator matches that search with sales in these dates." : "No sales in these dates yet."}</div>}
        {selling.map((r, i) => (
          <details key={r.cid} className="group border-b border-line last:border-0">
            <summary className={`grid cursor-pointer select-none grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-panel-2 ${grid}`}>
              <div className="flex min-w-0 items-center gap-3">
                <span className="num w-5 shrink-0 text-[13px] text-ink-3">{i + 1}</span>
                {r.p?.avatar_url ? <img src={r.p.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full" /> : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-panel-2 text-sm font-medium">{(r.p?.username ?? "?").slice(0, 1).toUpperCase()}</span>}
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-medium">{r.p?.username ?? "Unknown"}</div>
                  <div className="truncate text-[13px] text-ink-3">{r.p?.discord_username ? `@${r.p.discord_username}` : "Discord"}{chosen ? "" : `, ${num(r.promotes.length)} ${r.promotes.length === 1 ? "product" : "products"}`}</div>
                </div>
              </div>
              <div className="num text-right text-[15px] font-medium">{money(r.sales, cur)}</div>
              <div className="num hidden text-right text-sm text-ink-2 md:block">{num(r.purchases)}</div>
              <div className="num hidden text-right text-sm text-ink-2 md:block">{num(r.clicks)}</div>
              <div className="col-span-2 md:col-span-1">
                <SplitBar className="h-2 rounded-full" parts={PLACEMENT_KEYS.map((k) => ({ key: k, value: r.by[k].sales, color: PLACEMENT_COLOR[k], title: `${PLACEMENTS[k]}: ${num(r.by[k].purchases)} purchases, ${share(r.by[k].sales, r.sales)}` }))} />
              </div>
              <div className="num hidden text-right text-sm text-ink-3 md:block">{money(r.everSales, cur)}</div>
            </summary>
            <div className="grid grid-cols-1 gap-6 border-t border-line bg-panel-2 px-5 py-4 md:grid-cols-3">
              <div>
                <div className="label mb-2">By placement</div>
                {PLACEMENT_KEYS.filter((k) => r.by[k].sales > 0 || r.by[k].purchases > 0).map((k) => (
                  <div key={k} className="flex items-center gap-2 py-1 text-sm">
                    <span className={`h-2 w-2 rounded-sm ${PLACEMENT_COLOR[k]}`} />
                    <span>{PLACEMENTS[k]}</span>
                    <span className="num ml-auto text-[13px] text-ink-2">{share(r.by[k].sales, r.sales)}, {money(r.by[k].sales, cur)}</span>
                  </div>
                ))}
              </div>
              <div>
                <div className="label mb-2">By product</div>
                {[...r.byProduct.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([pid, v]) => (
                  <Link key={pid} href={`/app/products/${pid}/earnings?creator=${r.cid}&period=${period.key}`} className="flex items-center gap-2 py-1 text-sm underline-offset-4 hover:underline">
                    <span className="truncate">{productName.get(pid) ?? "Unknown"}</span>
                    <span className="num ml-auto text-[13px] text-ink-2">{money(v, cur)}</span>
                  </Link>
                ))}
              </div>
              <div>
                <div className="label mb-2">{num(r.linkCount)} live {r.linkCount === 1 ? "link" : "links"}</div>
                <div className="text-sm text-ink-2">{r.accounts.length ? r.accounts.join(", ") : "No links yet"}</div>
                <div className="mt-2 text-[13px] text-ink-3">Promotes {r.promotes.length ? r.promotes.map((pid) => productName.get(pid)).filter(Boolean).join(", ") : "nothing yet"}</div>
                <div className="mt-2 font-mono text-xs text-ink-3">Discord ID {r.p?.discord_id ?? "unknown"}</div>
              </div>
            </div>
          </details>
        ))}
      </div>

      {quiet.length > 0 && (
        <details className="card px-5 py-4">
          <summary className="cursor-pointer select-none text-sm text-ink-2 hover:text-ink">
            {num(quiet.length)} {quiet.length === 1 ? "creator" : "creators"} with no sales {period.key === "all" ? "yet" : "in these dates"}
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {quiet.map((r) => (
              <div key={r.cid} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm">
                <span className="truncate">{r.p?.username ?? "Unknown"}</span>
                <span className="ml-auto shrink-0 text-[13px] text-ink-3">{r.promotes.length === 0 ? "no product picked" : `${num(r.linkCount)} ${r.linkCount === 1 ? "link" : "links"}`}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-3">
        {PLACEMENT_KEYS.map((k) => <span key={k} className="flex items-center gap-2"><span className={`h-2 w-2 rounded-sm ${PLACEMENT_COLOR[k]}`} />{PLACEMENTS[k]}</span>)}
      </div>
    </Page>
  );
}
