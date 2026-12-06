import Link from "next/link";
import { getBrandMembers, getCatalog, getDataThrough, getLinks, getMe, getNav, getProductTotals, type Brand, type Profile } from "@/lib/data";
import { addBrand } from "@/lib/actions";
import { CreatorProducts } from "@/components/app/CreatorProducts";
import { Delta } from "@/components/app/Delta";
import { Flash } from "@/components/app/Flash";
import { Hero, StatStrip, trendStats } from "@/components/app/Hero";
import { Icon } from "@/components/app/Icon";
import { Page, SectionHead } from "@/components/app/Page";
import { Spark } from "@/components/app/Spark";
import { loadTrend, type Trend } from "@/lib/trend";
import { anchorPeriod, conversion, currencyFor, initials, isTeamRole, money, moneyParts, num, resolvePeriod } from "@/lib/util";

type SP = { ok?: string; error?: string; new?: string };

/** Home is always a dashboard. Nobody is dropped straight into a product. */
export default async function Home({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const me = (await getMe())!;
  return isTeamRole(me.role) ? <TeamHome sp={sp} /> : <CreatorHome sp={sp} me={me} />;
}

const last30 = (through: string | null) => anchorPeriod(resolvePeriod({ period: "30d" }), through);

/** One brand's last 30 days, for a card. */
async function brandTrend(b: Brand) {
  const through = await getDataThrough({ brand: b.id });
  const cur = currencyFor(b.marketplace);
  const trend = await loadTrend({ scope: { brand: b.id }, period: last30(through), through, cur, heading: `${b.name}, last 30 days` });
  return { through, cur, trend };
}

function BrandFigure({ trend, cur }: { trend: Trend; cur: string }) {
  const m = moneyParts(trend.total.sales, cur);
  return (
    <>
      <div className="figure mt-4 flex items-baseline whitespace-nowrap text-6xl sm:text-7xl">
        <span className="mr-[0.06em] text-[0.5em] text-ink-2">{m.symbol}</span>{m.whole}<span className="text-[0.42em] text-ink-2">.{m.fraction}</span>
      </div>
      <p className="mt-3 text-sm">
        {trend.before && trend.compare
          ? <><Delta now={trend.total.sales} before={trend.before.sales} className="font-medium" /><span className={trend.tone === "up" ? "text-up" : trend.tone === "down" ? "text-down" : "text-ink-2"}> vs {trend.compare}</span></>
          : <span className="text-ink-3">{trend.total.sales > 0 ? "Nothing earlier to compare with yet" : "Nothing sold in the last 30 days"}</span>}
      </p>
    </>
  );
}

// =====================================================================
// Creator
// =====================================================================
async function CreatorHome({ sp, me }: { sp: SP; me: Profile }) {
  const [{ brands }, catalog, links, through] = await Promise.all([getNav(), getCatalog(), getLinks({}), getDataThrough({})]);
  const period = last30(through);
  const totals = await getProductTotals(period.from, period.to);
  const live = new Map<string, number>();
  for (const l of links) if (!l.archived_at) live.set(l.product_id, (live.get(l.product_id) ?? 0) + 1);
  const picked = catalog.filter((c) => c.joined);
  const liveLinks = [...live.values()].reduce((s, n) => s + n, 0);
  const currencies = [...new Set(brands.map((b) => currencyFor(b.marketplace)))];
  const one = currencies.length === 1 ? currencies[0] : null;
  // one total across every brand only makes sense when they all sell in the same currency
  const trend = one ? await loadTrend({ scope: {}, period, through, cur: one, heading: "Your sales, last 30 days" }) : null;
  const perBrand = one ? null : new Map(await Promise.all(brands.map(async (b) => [b.id, await brandTrend(b)] as const)));
  const first = picked[0];

  if (brands.length === 0) {
    return (
      <Page width="max-w-2xl">
        <Flash ok={sp.ok} error={sp.error} />
        <div className="card p-6 sm:p-8">
          <h1 className="text-2xl font-medium">You are signed in, {me.username}. One thing left.</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
            You are not in a brand yet. Open the invite link your manager sent you. It adds you to the brand, and then you pick the products you want to promote.
            No link? Ask for one in Discord.
          </p>
        </div>
      </Page>
    );
  }

  return (
    <Page className="space-y-8">
      <Flash ok={sp.ok} error={sp.error} />
      {/* Someone with no link yet has nothing to count: the two steps lead instead of a figure that says zero. */}
      {liveLinks === 0 ? null : trend && one
        ? <Hero label="Your sales, last 30 days" cur={one} trend={trend} through={through}
            note={`Across ${num(picked.length)} ${picked.length === 1 ? "product" : "products"} and ${num(liveLinks)} ${liveLinks === 1 ? "link" : "links"}. Only you and the team can see your numbers.`} />
        : <h1 className="text-3xl font-medium">Your brands</h1>}

      {liveLinks === 0 && (
        <ol className="card divide-y divide-line">
          <li className="px-5 py-5 sm:px-6">
            <h1 className="text-2xl font-medium">Two steps to your first sale</h1>
            <p className="mt-1 text-[15px] text-ink-3">Nothing to connect, {me.username}. Pick a product, make a link, post it.</p>
          </li>
          <Step n={1} done={picked.length > 0} title="Pick a product" text={picked.length ? `You picked ${picked.map((p) => p.name).join(", ")}.` : "Every product of your brand is listed below. Press Promote this on the ones you want."}
            action={picked.length ? null : <a href="#products" className="btn-primary">Pick a product</a>} />
          <Step n={2} done={false} active={picked.length > 0} title="Get your links" text="One link for each place you post: bio, ManyChat, caption, story. Sales show up next to each one."
            action={first ? <Link href={`/app/products/${first.product_id}`} className="btn-primary">Get your links</Link> : null} />
        </ol>
      )}

      {trend && liveLinks > 0 && (
        <StatStrip stats={[...trendStats(trend, one!).filter((s) => s.label !== "Units"), { label: "Live links", value: num(liveLinks), sub: `in ${num(picked.length)} ${picked.length === 1 ? "product" : "products"}` }]} />
      )}

      <div id="products" className="scroll-mt-24 space-y-8">
        {brands.map((b) => {
          const cur = currencyFor(b.marketplace);
          const items = catalog.filter((c) => c.brand_id === b.id);
          const bt = perBrand?.get(b.id);
          return (
            <section key={b.id} aria-label={b.name} className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="tile h-10 w-10">{initials(b.name)}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-xl font-medium">{b.name}</h2>
                  <p className="text-[13px] text-ink-3">{num(items.length)} {items.length === 1 ? "product" : "products"}, you promote {num(items.filter((i) => i.joined).length)}</p>
                </div>
                <Link href={`/app/brands/${b.id}`} className="btn-ghost btn-sm">Open brand</Link>
              </div>
              {bt && bt.trend.total.sales > 0 && (
                <p className="text-sm text-ink-2">
                  <span className="num text-ink">{money(bt.trend.total.sales, cur)}</span> in the last 30 days{" "}
                  <Delta now={bt.trend.total.sales} before={bt.trend.before?.sales} />
                </p>
              )}
              <CreatorProducts items={items} totals={totals} liveLinks={live} cur={cur} back="/app" />
            </section>
          );
        })}
      </div>
    </Page>
  );
}

function Step({ n, title, text, done, active = !done, action }: { n: number; title: string; text: string; done: boolean; active?: boolean; action: React.ReactNode }) {
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-5 sm:px-6 ${!done && !active ? "opacity-55" : ""}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-medium ${done ? "border-up bg-up text-bg" : active ? "border-up text-up" : "border-line-2 text-ink-3"}`}>
        {done ? <Icon name="check" size={16} /> : n}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-base font-medium">{title}</div>
        <p className="mt-0.5 text-sm text-ink-3">{text}</p>
      </div>
      {action}
    </li>
  );
}

// =====================================================================
// Team
// =====================================================================
async function TeamHome({ sp }: { sp: SP }) {
  const { brands, products } = await getNav();
  const [cards, members, links] = await Promise.all([
    Promise.all(brands.map(async (b) => ({ b, ...(await brandTrend(b)) }))),
    getBrandMembers(),
    getLinks({}),
  ]);
  const productBrand = new Map(products.map((p) => [p.id, p.brand_id]));
  const count = <T,>(rows: T[], brandOf: (r: T) => string | undefined, id: string) => rows.filter((r) => brandOf(r) === id).length;
  const currencies = [...new Set(brands.map((b) => currencyFor(b.marketplace)))];
  const one = currencies.length === 1 && brands.length > 1 ? currencies[0] : null;
  const through = one ? await getDataThrough({}) : null;
  const all = one ? await loadTrend({ scope: {}, period: last30(through), through, cur: one, heading: "Sales across every brand, last 30 days", withBonus: true }) : null;

  return (
    <Page className="space-y-8">
      <Flash ok={sp.ok} error={sp.error} />
      {all && one
        ? <><Hero label="Sales across every brand, last 30 days" cur={one} trend={all} through={through} /><StatStrip stats={trendStats(all, one, { bonus: true })} /></>
        : (
          <div>
            <h1 className="text-3xl font-medium">{brands.length === 0 ? "Set up your first brand" : "Your brands"}</h1>
            <p className="mt-2 text-[15px] text-ink-3">
              {brands.length === 0 ? "Add the brand, connect its Amazon Ads, add its products, then send creators one invite link."
                : currencies.length > 1 ? "Sales for the last 30 days. Each brand is shown in its own currency, so they are not added together." : "Sales for the last 30 days."}
            </p>
          </div>
        )}

      {cards.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {cards.map(({ b, cur, trend }) => {
            const nProducts = products.filter((p) => p.brand_id === b.id && p.status === "active").length;
            const nCreators = count(members, (m) => m.brand_id, b.id);
            const nLinks = links.filter((l) => !l.archived_at && productBrand.get(l.product_id) === b.id).length;
            return (
              <Link key={b.id} href={`/app/brands/${b.id}`} className="card flex flex-col overflow-hidden transition-colors hover:border-line-2">
                <div className="p-5 pb-0 sm:p-6 sm:pb-0">
                  <div className="flex items-center gap-3">
                    <span className="tile h-10 w-10">{initials(b.name)}</span>
                    <span className="min-w-0 flex-1 truncate text-xl font-medium">{b.name}</span>
                    <span className="pill-muted">{b.marketplace}</span>
                  </div>
                  <BrandFigure trend={trend} cur={cur} />
                </div>
                <Spark id={`s-${b.id}`} values={trend.points.map((p) => p.value)} tone={trend.tone} className="mt-2 h-20" />
                <dl className="mt-auto flex flex-wrap gap-x-6 gap-y-1 border-t border-line px-5 py-3.5 text-sm text-ink-3 sm:px-6">
                  <div><dd className="num inline text-ink">{num(nProducts)}</dd> <dt className="inline">{nProducts === 1 ? "product" : "products"}</dt></div>
                  <div><dd className="num inline text-ink">{num(nCreators)}</dd> <dt className="inline">{nCreators === 1 ? "creator" : "creators"}</dt></div>
                  <div><dd className="num inline text-ink">{num(nLinks)}</dd> <dt className="inline">live {nLinks === 1 ? "link" : "links"}</dt></div>
                  <div><dd className="num inline text-ink">{conversion(trend.total.purchases, trend.total.clicks)}</dd> <dt className="inline">conversion</dt></div>
                </dl>
              </Link>
            );
          })}
        </div>
      )}

      <details id="new-brand" className="card scroll-mt-24 p-5 sm:p-6" open={brands.length === 0 || sp.new === "1"}>
        <summary className="flex cursor-pointer select-none items-center gap-3">
          <span className="tile h-10 w-10 border border-dashed border-line-2 bg-transparent text-ink-2"><Icon name="plus" size={16} /></span>
          <span className="text-base font-medium">Add a brand</span>
        </summary>
        <form action={addBrand} className="mt-5 grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-[1fr_200px_auto]">
          <input name="name" required maxLength={80} placeholder="Brand name" className="input" aria-label="Brand name" />
          <select name="marketplace" className="select" defaultValue="US" aria-label="Amazon marketplace">
            <option value="US">US, amazon.com</option>
            <option value="UK">UK, amazon.co.uk</option>
            <option value="CA">CA, amazon.ca</option>
            <option value="DE">DE, amazon.de</option>
            <option value="FR">FR, amazon.fr</option>
            <option value="IT">IT, amazon.it</option>
            <option value="ES">ES, amazon.es</option>
          </select>
          <button className="btn-primary">Add brand</button>
        </form>
        <p className="mt-3 text-[13px] text-ink-3">The marketplace sets the currency and which Amazon site the brand&apos;s links open.</p>
      </details>
    </Page>
  );
}
