import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getAmazonStatus, getBrand, getBrandMembers, getCatalog, getDataThrough, getLinkTotals, getLinks, getMe, getNav, getProductTotals, getProfilesByIds,
  type Brand,
} from "@/lib/data";
import { AutoForm } from "@/components/app/AutoForm";
import { CreatorProducts } from "@/components/app/CreatorProducts";
import { Delta } from "@/components/app/Delta";
import { Flash } from "@/components/app/Flash";
import { Hero, StatStrip, trendStats } from "@/components/app/Hero";
import { Icon } from "@/components/app/Icon";
import { Page, SectionHead } from "@/components/app/Page";
import { PeriodSelect } from "@/components/app/PeriodSelect";
import { loadTrend } from "@/lib/trend";
import { ZERO, addTotals, anchorPeriod, conversion, currencyFor, initials, isTeamRole, money, num, resolvePeriod, salesLabel, share, type Period, type Totals } from "@/lib/util";

type SP = { period?: string; from?: string; to?: string; ok?: string; error?: string };

export default async function BrandPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = (await getMe())!;
  const brand = await getBrand(id);
  if (!brand) notFound();
  return isTeamRole(me.role) ? <TeamBrand brand={brand} sp={sp} /> : <CreatorBrand brand={brand} sp={sp} />;
}

const filters = (period: Period, sp: SP) => (
  <AutoForm className="flex flex-wrap items-center gap-2">
    <PeriodSelect period={period} withDates from={sp.from} to={sp.to} compact />
  </AutoForm>
);

// =====================================================================
// Creator: my numbers for this brand, and its products to pick from
// =====================================================================
async function CreatorBrand({ brand, sp }: { brand: Brand; sp: SP }) {
  const cur = currencyFor(brand.marketplace);
  const [through, catalog, links] = await Promise.all([getDataThrough({ brand: brand.id }), getCatalog(), getLinks({ brand: brand.id })]);
  const period = anchorPeriod(resolvePeriod(sp, undefined, "30d"), through);
  const label = salesLabel(period, `Your ${brand.name} sales`);
  const [trend, totals] = await Promise.all([
    loadTrend({ scope: { brand: brand.id }, period, through, cur, heading: label }),
    getProductTotals(period.from, period.to),
  ]);
  const items = catalog.filter((c) => c.brand_id === brand.id);
  const live = new Map<string, number>();
  for (const l of links) if (!l.archived_at) live.set(l.product_id, (live.get(l.product_id) ?? 0) + 1);
  const picked = items.filter((i) => i.joined).length;
  return (
    <Page className="space-y-8">
      <Flash ok={sp.ok} error={sp.error} />
      <Hero label={label} cur={cur} trend={trend} through={through} filters={filters(period, sp)} />
      {picked > 0 && <StatStrip stats={trendStats(trend, cur).filter((s) => s.label !== "Units")} />}
      <section className="space-y-4">
        <SectionHead title={`${brand.name} products`}
          note={picked === 0 ? "Pick the ones you want to promote. You can add more whenever you like." : `You promote ${num(picked)} of ${num(items.length)}. Press Promote this to add another.`} />
        <CreatorProducts items={items} totals={totals} liveLinks={live} cur={cur} back={`/app/brands/${brand.id}`} />
      </section>
    </Page>
  );
}

// =====================================================================
// Team: the whole brand
// =====================================================================
async function TeamBrand({ brand, sp }: { brand: Brand; sp: SP }) {
  const id = brand.id;
  const cur = currencyFor(brand.marketplace);
  const [through, nav, members, amazon] = await Promise.all([getDataThrough({ brand: id }), getNav(), getBrandMembers(id), getAmazonStatus(id)]);
  const products = nav.products.filter((p) => p.brand_id === id);
  const period = anchorPeriod(resolvePeriod(sp, undefined, "30d"), through);
  const label = salesLabel(period);
  const [trend, productTotals, links, linkTotals] = await Promise.all([
    loadTrend({ scope: { brand: id }, period, through, cur, heading: `${brand.name}: ${label}`, withBonus: true }),
    getProductTotals(period.from, period.to),
    getLinks({ brand: id }),
    getLinkTotals({ brand: id, from: period.from, to: period.to }),
  ]);
  const before = trend.prev ? await getProductTotals(trend.prev.from, trend.prev.to) : null;

  const rows = products
    .map((p) => ({ p, t: productTotals.get(p.id) ?? ZERO, b: before?.get(p.id) }))
    .filter((r) => r.p.status === "active" || r.t.sales > 0 || r.t.clicks > 0)
    .sort((a, b) => b.t.sales - a.t.sales || b.t.clicks - a.t.clicks || a.p.name.localeCompare(b.p.name));
  const top = Math.max(...rows.map((r) => r.t.sales), 0);

  // who sold it, across every product of the brand
  const per = new Map<string, { t: Totals; products: Set<string> }>();
  for (const l of links) {
    const c = per.get(l.owner_id) ?? { t: ZERO, products: new Set<string>() };
    const lt = linkTotals.get(l.id);
    if (lt) { c.t = addTotals(c.t, lt); if (lt.sales > 0 || lt.clicks > 0) c.products.add(l.product_id); }
    per.set(l.owner_id, c);
  }
  const ranked = [...per.entries()].filter(([, c]) => c.t.sales > 0 || c.t.purchases > 0).sort((a, b) => b[1].t.sales - a[1].t.sales || b[1].t.purchases - a[1].t.purchases);
  const profiles = await getProfilesByIds(ranked.slice(0, 6).map(([cid]) => cid));
  const creatorCount = new Set([...members.map((m) => m.creator_id), ...links.map((l) => l.owner_id)]).size;

  const connected = (amazon.connected && !!amazon.advertiser_id) || !!brand.tag_template;
  const live = products.filter((p) => p.status === "active").length;
  const setup = !connected || live === 0 || members.length === 0;
  const keep = period.key === "custom" ? `?from=${period.from}&to=${period.to}` : period.key !== "30d" ? `?period=${period.key}` : "";
  const th = "pb-2 pl-4 text-right text-[13px] font-normal text-ink-3 whitespace-nowrap";
  const td = "num py-3 pl-4 text-right text-sm whitespace-nowrap";

  return (
    <Page className="space-y-8">
      <Flash ok={sp.ok} error={sp.error} />

      {setup && (
        <ol className="card divide-y divide-line">
          <li className="px-5 py-5 sm:px-6">
            <h2 className="text-xl font-medium">Three things before {brand.name} can sell</h2>
            <p className="mt-1 text-sm text-ink-3">Once all three are done this box goes away.</p>
          </li>
          <SetupStep n={1} done={connected} title="Connect Amazon Ads" text="So every link is tagged the moment it is made and sales come in every night."
            href={`/app/brands/${id}/settings#amazon`} action="Connect Amazon" />
          <SetupStep n={2} done={live > 0} title="Add a product" text="A name and the Amazon page its links open." href={`/app/brands/${id}/products?new=1`} action="Add a product" />
          <SetupStep n={3} done={members.length > 0} title="Invite creators" text="One link for the whole brand. Creators join, then pick the products they want to promote."
            href={`/app/brands/${id}/creators?invite=1`} action="Invite creators" />
        </ol>
      )}

      <Hero label={label} cur={cur} trend={trend} through={through} filters={filters(period, sp)}
        note={`From ${num(creatorCount)} ${creatorCount === 1 ? "creator" : "creators"} across ${num(live)} ${live === 1 ? "product" : "products"}. Sales include brand halo.`} />
      <StatStrip stats={trendStats(trend, cur, { bonus: true })} />

      <section className="card p-5 sm:p-6">
        <SectionHead title="By product" right={<Link href={`/app/brands/${id}/products`} className="btn-ghost btn-sm">All products</Link>} />
        {rows.length === 0 ? <p className="mt-4 text-sm text-ink-2">No products yet. <Link href={`/app/brands/${id}/products?new=1`} className="underline underline-offset-4">Add the first one.</Link></p> : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse">
              <thead>
                <tr>
                  <th scope="col" className="pb-2 text-left text-[13px] font-normal text-ink-3">Product</th>
                  <th scope="col" className={th}>Sales</th>
                  <th scope="col" className={th}>{trend.compare ? `vs ${trend.compare}` : ""}</th>
                  <th scope="col" className={th}>Share</th>
                  <th scope="col" className={th}>Purchases</th>
                  <th scope="col" className={th}>Clicks</th>
                  <th scope="col" className={th}>Conversion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ p, t, b }) => (
                  <tr key={p.id} className="border-t border-line">
                    <th scope="row" className="py-3 text-left font-normal">
                      <Link href={`/app/products/${p.id}${keep}`} className="group flex items-center gap-3">
                        <span className="tile h-9 w-9 text-xs">{initials(p.name)}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-medium underline-offset-4 group-hover:underline">{p.name}{p.status === "archived" && <span className="pill-muted ml-2">archived</span>}</span>
                          <span className="mt-1.5 block h-1 w-28 overflow-hidden rounded-full bg-line sm:w-44"><span className="block h-full rounded-full bg-ink" style={{ width: `${top > 0 ? (t.sales / top) * 100 : 0}%` }} /></span>
                        </span>
                      </Link>
                    </th>
                    <td className={`${td} text-[15px] font-medium ${t.sales > 0 ? "" : "text-ink-3"}`}>{money(t.sales, cur)}</td>
                    <td className={td}><Delta now={t.sales} before={b?.sales} /></td>
                    <td className={`${td} text-ink-3`}>{trend.total.sales > 0 ? share(t.sales, trend.total.sales) : ""}</td>
                    <td className={`${td} text-ink-2`}>{num(t.purchases)}</td>
                    <td className={`${td} text-ink-2`}>{num(t.clicks)}</td>
                    <td className={`${td} text-ink-2`}>{conversion(t.purchases, t.clicks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <SectionHead title="Top creators" right={<Link href={`/app/brands/${id}/creators${keep}`} className="btn-ghost btn-sm">All {num(creatorCount)} creators</Link>} />
        {ranked.length === 0 ? <p className="mt-4 text-sm text-ink-2">No sales in these dates yet.</p> : (
          <ol className="mt-4 divide-y divide-line">
            {ranked.slice(0, 6).map(([cid, c], i) => {
              const p = profiles.get(cid);
              return (
                <li key={cid} className="flex items-center gap-3 py-3">
                  <span className="num w-5 shrink-0 text-[13px] text-ink-3">{i + 1}</span>
                  {p?.avatar_url ? <img src={p.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full" /> : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-panel-2 text-sm font-medium">{(p?.username ?? "?").slice(0, 1).toUpperCase()}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{p?.username ?? "Unknown"}</span>
                    <span className="block truncate text-[13px] text-ink-3">{num(c.t.purchases)} {c.t.purchases === 1 ? "purchase" : "purchases"}, {num(c.t.clicks)} clicks, {num(c.products.size)} {c.products.size === 1 ? "product" : "products"}</span>
                  </span>
                  <span className="num text-right">
                    <span className="block text-[15px] font-medium">{money(c.t.sales, cur)}</span>
                    <span className="block text-[13px] text-ink-3">{share(c.t.sales, trend.total.sales)}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </Page>
  );
}

function SetupStep({ n, done, title, text, href, action }: { n: number; done: boolean; title: string; text: string; href: string; action: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-medium ${done ? "border-up bg-up text-bg" : "border-line-2 text-ink-2"}`}>
        {done ? <Icon name="check" size={16} /> : n}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <div className={`text-base font-medium ${done ? "text-ink-2" : ""}`}>{title}</div>
        <p className="mt-0.5 text-sm text-ink-3">{text}</p>
      </div>
      {!done && <Link href={href} className="btn-primary btn-sm">{action}</Link>}
    </li>
  );
}
