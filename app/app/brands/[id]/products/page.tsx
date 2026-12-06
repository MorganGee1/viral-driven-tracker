import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAllMemberships, getBrand, getBrandMembers, getDataThrough, getLinks, getMe, getNav, getProductTotals } from "@/lib/data";
import { addProduct } from "@/lib/actions";
import { Delta } from "@/components/app/Delta";
import { Flash } from "@/components/app/Flash";
import { Page, SectionHead } from "@/components/app/Page";
import { ZERO, addDays, anchorPeriod, currencyFor, initials, isTeamRole, money, num, resolvePeriod } from "@/lib/util";

type SP = { ok?: string; error?: string; new?: string };

/** Every product of the brand, what each sold in the last 30 days, and the form to add another. */
export default async function BrandProducts({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = (await getMe())!;
  if (!isTeamRole(me.role)) redirect(`/app/brands/${id}`);
  const brand = await getBrand(id);
  if (!brand) notFound();
  const cur = currencyFor(brand.marketplace);
  const [through, nav, links, memberships, members] = await Promise.all([getDataThrough({ brand: id }), getNav(), getLinks({ brand: id }), getAllMemberships(), getBrandMembers(id)]);
  const products = nav.products.filter((p) => p.brand_id === id);
  const period = anchorPeriod(resolvePeriod({ period: "30d" }), through);
  const [now, before] = await Promise.all([
    getProductTotals(period.from, period.to),
    getProductTotals(addDays(period.from!, -30), addDays(period.from!, -1)),
  ]);
  const rows = [...products].sort((a, b) =>
    a.status === b.status ? (now.get(b.id)?.sales ?? 0) - (now.get(a.id)?.sales ?? 0) || a.name.localeCompare(b.name) : a.status === "active" ? -1 : 1);
  const active = products.filter((p) => p.status === "active");
  const liveLinks = links.filter((l) => !l.archived_at);
  const untracked = liveLinks.filter((l) => !l.amazon_tag).length;
  const back = `/app/brands/${id}/products`;
  const summary: [string, string][] = [
    ["Live products", num(active.length)],
    ["Creators in the brand", num(members.length)],
    ["Live links", num(liveLinks.length)],
    ["Links not tracked yet", num(untracked)],
  ];

  return (
    <Page>
      <Flash ok={sp.ok} error={sp.error} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <SectionHead title="Products" note={`${num(active.length)} live${products.length > active.length ? `, ${num(products.length - active.length)} archived` : ""}. Creators in ${brand.name} can pick any live product themselves.`} />

          <details className="card p-5" open={products.length === 0 || sp.new === "1" || !!sp.error}>
            <summary className="flex cursor-pointer select-none items-center gap-3"><span className="btn-primary">Add a product</span></summary>
            <form action={addProduct} className="mt-4 grid max-w-xl grid-cols-1 gap-3">
              <input type="hidden" name="brand_id" value={id} />
              <input type="hidden" name="back" value={back} />
              <label className="block"><span className="label mb-1.5 block">Product name</span>
                <input name="name" required maxLength={80} placeholder="Lash Serum" className="input" /></label>
              <label className="block"><span className="label mb-1.5 block">Amazon page its links open</span>
                <input name="page_url" required placeholder="https://www.amazon.com/dp/B0XXXXXXXX" className="input font-mono text-xs" /></label>
              <label className="block"><span className="label mb-1.5 block">Name for that Amazon page (optional)</span>
                <input name="page_name" maxLength={80} placeholder="Main page" className="input" /></label>
              <div><button className="btn-primary">Add product</button></div>
              <p className="text-[13px] text-ink-3">More Amazon pages can be added later in the product&apos;s Settings.</p>
            </form>
          </details>

          <ul className="card divide-y divide-line overflow-hidden">
            {rows.length === 0 && <li className="px-5 py-6 text-sm text-ink-2">No products yet. Add the first one above.</li>}
            {rows.map((p) => {
              const t = now.get(p.id) ?? ZERO;
              const creators = memberships.filter((m) => m.product_id === p.id).length;
              const n = liveLinks.filter((l) => l.product_id === p.id).length;
              return (
                <li key={p.id}>
                  <Link href={`/app/products/${p.id}`} className={`flex items-center gap-4 px-4 py-4 transition-colors hover:bg-panel-2 sm:px-5 ${p.status === "archived" ? "opacity-55" : ""}`}>
                    <span className="tile h-11 w-11">{initials(p.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-base font-medium">{p.name}</span>
                        <span className={p.status === "active" ? "pill-live" : "pill-muted"}>{p.status === "active" ? "Live" : "Archived"}</span>
                      </span>
                      <span className="block truncate text-[13px] text-ink-3">{num(creators)} {creators === 1 ? "creator" : "creators"}, {num(n)} {n === 1 ? "link" : "links"}, {num(t.clicks)} clicks in the last 30 days</span>
                    </span>
                    <span className="num text-right">
                      <span className="block text-base font-medium">{money(t.sales, cur)}</span>
                      <span className="block text-[13px]"><Delta now={t.sales} before={before.get(p.id)?.sales} /></span>
                    </span>
                    <span className="btn-ghost btn-sm hidden sm:inline-flex">Open</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        <aside className="card p-5">
          <h2 className="text-base font-medium">{brand.name} at a glance</h2>
          <dl className="mt-3 divide-y divide-line">
            {summary.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="text-sm text-ink-3">{k}</dt><dd className="num text-base font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {untracked > 0 && <p className="mt-3 text-[13px] text-amber">Links that are not tracked do not count sales. Connect Amazon Ads in Settings and they are tagged for you.</p>}
          <Link href={`/app/brands/${id}/creators?invite=1`} className="btn-ghost mt-4 w-full">Invite creators</Link>
        </aside>
      </div>
    </Page>
  );
}
