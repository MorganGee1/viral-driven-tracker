import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getDataThrough, getLinkTotals, getLinks, getMe, getMemberIds, getProduct, getProfilesByIds,
  type Profile,
} from "@/lib/data";
import { AutoForm } from "@/components/app/AutoForm";
import { Flash } from "@/components/app/Flash";
import { Hero, StatStrip, trendStats } from "@/components/app/Hero";
import { LinkRow } from "@/components/app/LinkRow";
import { NewLinkForm } from "@/components/app/NewLinkForm";
import { OverviewView } from "@/components/app/Overview";
import { PeriodSelect } from "@/components/app/PeriodSelect";
import { CopyButton } from "@/components/app/CopyButton";
import { buildOverview } from "@/lib/overview";
import { loadTrend } from "@/lib/trend";
import { ZERO, anchorPeriod, copyUrl, currencyFor, isTeamRole, num, resolvePeriod, salesLabel } from "@/lib/util";

type SP = { period?: string; from?: string; to?: string; creator?: string; ok?: string; error?: string; new?: string };

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = (await getMe())!;
  const data = await getProduct(id);
  if (!data) notFound();
  return isTeamRole(me.role) ? <TeamOverview id={id} sp={sp} /> : <CreatorLinks id={id} sp={sp} me={me} />;
}

/** The dates on the page as a query string, so links and forms keep them. Last 30 days is the default and needs none. */
const keepDates = (period: { key: string; from: string | null; to: string | null }) =>
  period.key === "custom" ? `from=${period.from}&to=${period.to}` : period.key !== "30d" ? `period=${period.key}` : "";

// =====================================================================
// Creator: my links for this product, and nothing else
// =====================================================================
async function CreatorLinks({ id, sp }: { id: string; sp: SP; me: Profile }) {
  const { product, brand, pages } = (await getProduct(id))!;
  const cur = currencyFor(brand.marketplace);
  const through = await getDataThrough({ product: id });
  const period = anchorPeriod(resolvePeriod(sp, undefined, "30d"), through);
  const label = salesLabel(period, "Your sales");
  const [links, totals, trend] = await Promise.all([
    getLinks({ product: id }),
    getLinkTotals({ product: id, from: period.from, to: period.to }),
    loadTrend({ scope: { product: id }, period, through, cur, heading: `${product.name}: ${label}` }),
  ]);
  const live = links.filter((l) => !l.archived_at);
  const archived = links.filter((l) => l.archived_at);
  const pageOf = new Map(pages.map((p) => [p.id, p]));
  const livePages = pages.filter((p) => !p.archived_at);
  const keep = keepDates(period);
  const back = `/app/products/${id}${keep ? `?${keep}` : ""}`;
  const fresh = sp.new ? links.find((l) => l.id === sp.new) : undefined;
  const addr = (l: (typeof links)[number]) => copyUrl(product.deep_links, l, pageOf.get(l.page_id)?.url ?? "");
  const urlOf = (l: (typeof links)[number]) => addr(l).url;
  const row = (l: (typeof links)[number]) => (
    <LinkRow key={l.id} link={l} url={urlOf(l)} plainUrl={addr(l).deep ? addr(l).plain : undefined} deepWaiting={addr(l).waiting} plainOnly={addr(l).plainOnly} pageName={pages.length > 1 ? pageOf.get(l.page_id)?.name ?? null : null}
      totals={totals.get(l.id) ?? ZERO} cur={cur} team={false} back={back} fresh={l.id === sp.new} />
  );

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} error={sp.error} />
      {fresh && (
        <div className="rounded-2xl border border-up/40 bg-up/5 p-4 sm:p-5">
          <div className="text-base font-medium text-up">Your link is ready: {fresh.name}</div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1 basis-56 truncate rounded-lg bg-bg px-3 py-2.5 font-mono text-xs text-ink-2">{urlOf(fresh)}</div>
            <CopyButton text={urlOf(fresh)} />
          </div>
          {addr(fresh).deep && <p className="mt-2 text-[13px] text-ink-2">This link opens the Amazon app on a phone, where the shopper is already signed in.</p>}
          {addr(fresh).waiting && <p className="mt-2 text-[13px] text-ink-2">The app-opening link for this one is still being made. This plain Amazon link works in the meantime.</p>}
          {addr(fresh).plainOnly && <p className="mt-2 text-[13px] text-ink-2">TikTok links are always the plain Amazon link. This is the one to post.</p>}
          {!fresh.amazon_tag && <p className="mt-2 text-[13px] text-amber">Tracking has not been attached to this link yet. Your manager does that. Wait for it to show as tracked before you post it, or its sales will not count for you.</p>}
        </div>
      )}

      <Hero size="md" label={label} cur={cur} trend={trend} through={through}
        filters={<AutoForm className="flex items-center gap-2"><PeriodSelect period={period} compact /></AutoForm>}
        note={<>Amazon takes a day or two to report a sale, so today always looks low. <Link href={`/app/brands/${brand.id}`} className="text-ink-2 underline underline-offset-4 hover:text-ink">More {brand.name} products</Link></>} />
      {links.length > 0 && <StatStrip stats={trendStats(trend, cur).filter((s) => s.label !== "Units")} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* on a phone: someone with links wants to copy one, so the links come first. With none yet, the form does. */}
        <div className={`min-w-0 space-y-3 lg:order-1 ${live.length ? "order-1" : "order-2"}`}>
          <h2 className="text-xl font-medium">Your links{live.length ? <span className="ml-2 text-base font-normal text-ink-3">{num(live.length)}</span> : null}</h2>
          {live.length === 0 && <div className="card p-5 text-[15px] text-ink-2">No links yet. Make one for each account and each place you post: bio, ManyChat, caption, story.</div>}
          {live.map(row)}
          {archived.length > 0 && (
            <details className="pt-2">
              <summary className="cursor-pointer select-none text-sm text-ink-3 hover:text-ink">Archived links, {num(archived.length)}</summary>
              <div className="mt-3 space-y-3">{archived.map(row)}</div>
            </details>
          )}
        </div>
        <div className={`min-w-0 lg:order-2 ${live.length ? "order-2" : "order-1"}`}>
          <NewLinkForm key={links.length} productId={id} back={back} pages={livePages.map((p) => ({ id: p.id, name: p.name }))}
            accounts={links.map((l) => ({ platform: l.platform, account: l.account }))} />
          <p className="mt-3 px-1 text-[13px] leading-relaxed text-ink-3">
            You only ever see your own links and numbers for {product.name}. Other creators cannot see yours.
          </p>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// Team: product overview
// =====================================================================
async function TeamOverview({ id, sp }: { id: string; sp: SP }) {
  const { product, brand } = (await getProduct(id))!;
  const cur = currencyFor(brand.marketplace);
  const through = await getDataThrough({ product: id });
  const period = anchorPeriod(resolvePeriod(sp, undefined, "30d"), through);
  const [links, totals, members] = await Promise.all([
    getLinks({ product: id }),
    getLinkTotals({ product: id, from: period.from, to: period.to }),
    getMemberIds(id),
  ]);
  const memberIds = members.map((m) => m.creator_id);
  const creatorIds = [...new Set([...memberIds, ...links.map((l) => l.owner_id)])];
  const profiles = await getProfilesByIds(creatorIds);
  const chosen = sp.creator && creatorIds.includes(sp.creator) ? sp.creator : null;
  const names = new Map([...profiles.values()].map((p) => [p.id, p.username]));
  const label = `${salesLabel(period)}${chosen ? `, ${names.get(chosen) ?? "Unknown"} only` : ""}`;
  const trend = await loadTrend({
    scope: { product: id }, period, through, cur, heading: `${product.name}: ${label}`,
    linkIds: chosen ? links.filter((l) => l.owner_id === chosen).map((l) => l.id) : null,
    withBonus: !chosen, // Amazon reports the bonus per link, but it is only added up here for the whole product
  });
  const o = buildOverview({ links, totals, before: null, names, memberIds, chosen });
  const people = creatorIds.map((cid) => profiles.get(cid)).filter((p): p is Profile => !!p).sort((a, b) => a.username.localeCompare(b.username));

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />
      <OverviewView
        productId={id} cur={cur} label={label} trend={trend} through={through}
        chosen={chosen ? { id: chosen, name: names.get(chosen) ?? "Unknown" } : null} keep={keepDates(period)} o={o}
        filters={
          <AutoForm className="flex flex-wrap items-center gap-2">
            <PeriodSelect period={period} withDates from={sp.from} to={sp.to} compact />
            <label className="block">
              <span className="sr-only">Creator</span>
              <select name="creator" defaultValue={chosen ?? ""} className="select min-w-40 py-1.5" title="Creator">
                <option value="">All creators</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.username}</option>)}
              </select>
            </label>
          </AutoForm>
        }
      />
    </>
  );
}
