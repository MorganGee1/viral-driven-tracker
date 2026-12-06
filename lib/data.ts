import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { type Placement, type Platform, type Role, type Totals, ZERO } from "@/lib/util";

export type Profile = {
  id: string; username: string; discord_username: string | null; discord_id: string | null;
  avatar_url: string | null; role: Role; created_at: string;
};
/** amazon_app: which Login with Amazon app this brand connects through. See lib/amazon.ts. */
export type Brand = { id: string; name: string; marketplace: string; tag_template: string | null; amazon_app: "direct" | "partner" };
export type Product = { id: string; brand_id: string; name: string; status: "active" | "archived"; deep_links: boolean; created_at: string };
export type AmazonPage = { id: string; product_id: string; name: string; url: string; archived_at: string | null };
export type Link = {
  id: string; short_id: string; product_id: string; page_id: string; owner_id: string;
  platform: Platform; account: string; placement: Placement; name: string; note: string | null;
  amazon_tag: string | null; archived_at: string | null; created_at: string;
  deep_url: string | null; deep_id: string | null; deep_dest: string | null;
};
export type Invite = {
  id: string; code: string; name: string; role: "creator" | "team"; product_id: string | null; brand_id: string | null;
  active: boolean; expires_at: string | null; max_uses: number | null; uses: number; created_at: string;
};
export type DayRow = Totals & { day: string };

const PROFILE_COLS = "id, username, discord_username, discord_id, avatar_url, role, created_at";
const LINK_COLS = "id, short_id, product_id, page_id, owner_id, platform, account, placement, name, note, amazon_tag, archived_at, created_at, deep_url, deep_id, deep_dest";

type Res<T> = { data: T[] | null; error: { message: string } | null };

/** The database hands back at most 1,000 rows per request. This keeps asking until it has them all. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<Res<T>>): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let i = 0; ; i += size) {
    const { data, error } = await page(i, i + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < size) return out;
  }
}

export const getMe = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select(PROFILE_COLS).eq("id", user.id).maybeSingle();
  return (data as Profile | null) ?? null;
});

/** Brands and products this person is allowed to see (the database decides). */
export const getNav = cache(async () => {
  const supabase = await createClient();
  const [brands, products] = await Promise.all([
    fetchAll<Brand>((a, b) => supabase.from("brands").select("id, name, marketplace, tag_template, amazon_app").order("name").order("id").range(a, b)),
    fetchAll<Product>((a, b) => supabase.from("products").select("id, brand_id, name, status, deep_links, created_at").order("name").order("id").range(a, b)),
  ]);
  return { brands, products };
});

export const getProduct = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data: product } = await supabase.from("products").select("id, brand_id, name, status, deep_links, created_at").eq("id", id).maybeSingle();
  if (!product) return null;
  const [{ data: brand }, { data: pages, error }] = await Promise.all([
    supabase.from("brands").select("id, name, marketplace, tag_template, amazon_app").eq("id", product.brand_id).maybeSingle(),
    supabase.from("amazon_pages").select("id, product_id, name, url, archived_at").eq("product_id", id).order("created_at"),
  ]);
  if (error) throw new Error(error.message);
  if (!brand) return null;
  return { product: product as Product, brand: brand as Brand, pages: (pages ?? []) as AmazonPage[] };
});

export async function getBrand(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("brands").select("id, name, marketplace, tag_template, amazon_app").eq("id", id).maybeSingle();
  return (data as Brand | null) ?? null;
}

/** Every link in a product the person may see: all of them for the team, their own for a creator. */
export async function getLinks(filter: { product?: string; brand?: string }) {
  const supabase = await createClient();
  if (filter.brand) {
    const { products } = await getNav();
    const ids = products.filter((p) => p.brand_id === filter.brand).map((p) => p.id);
    if (!ids.length) return [] as Link[];
    return fetchAll<Link>((a, b) => supabase.from("links").select(LINK_COLS).in("product_id", ids).order("created_at", { ascending: false }).order("id").range(a, b));
  }
  return fetchAll<Link>((a, b) => {
    let q = supabase.from("links").select(LINK_COLS);
    if (filter.product) q = q.eq("product_id", filter.product);
    return q.order("created_at", { ascending: false }).order("id").range(a, b);
  });
}

export async function getProfilesByIds(ids: string[]) {
  const map = new Map<string, Profile>();
  const unique = [...new Set(ids)];
  if (!unique.length) return map;
  const supabase = await createClient();
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await supabase.from("profiles").select(PROFILE_COLS).in("id", unique.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const p of (data ?? []) as Profile[]) map.set(p.id, p);
  }
  return map;
}

export async function getAllProfiles() {
  const supabase = await createClient();
  return fetchAll<Profile>((a, b) => supabase.from("profiles").select(PROFILE_COLS).order("created_at").order("id").range(a, b));
}

/** Creator ids who joined this product through an invite link. */
export async function getMemberIds(productId: string) {
  const supabase = await createClient();
  const rows = await fetchAll<{ creator_id: string; joined_at: string }>((a, b) =>
    supabase.from("memberships").select("creator_id, joined_at").eq("product_id", productId).order("joined_at").order("creator_id").range(a, b));
  return rows;
}

export async function getAllMemberships() {
  const supabase = await createClient();
  return fetchAll<{ creator_id: string; product_id: string }>((a, b) =>
    supabase.from("memberships").select("creator_id, product_id").order("product_id").order("creator_id").range(a, b));
}

/** Invite links. A brand's own links (brand), the older one-product links (product), or the team's. */
export async function getInvites(filter: { product?: string; brand?: string; role: "creator" | "team" }) {
  const supabase = await createClient();
  const run = (cols: string) => {
    let q = supabase.from("invites").select(cols).eq("role", filter.role);
    if (filter.product) q = q.eq("product_id", filter.product);
    if (filter.brand) q = q.eq("brand_id", filter.brand);
    return q.order("created_at", { ascending: false });
  };
  const cols = "id, code, name, role, product_id, active, expires_at, max_uses, uses, created_at";
  const { data, error } = await run(`${cols}, brand_id`);
  if (!error) return (data ?? []) as unknown as Invite[];
  // A database that has not had the brand update run yet has no brand links: show the older ones.
  if (filter.brand) return [];
  const old = await run(cols);
  if (old.error) throw new Error(old.error.message);
  return ((old.data ?? []) as unknown as Omit<Invite, "brand_id">[]).map((i) => ({ ...i, brand_id: null }));
}

/**
 * Has supabase/schema.sql been run since brands got their own invite links (6 Dec 2026)?
 * Until it has, everything still works the way it did: creators keep the products they already joined and
 * the team sees the same numbers. Only the new parts (brand invite links, picking more products) wait for it.
 */
export const brandsReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { error } = await supabase.from("brand_memberships").select("brand_id").limit(1);
  return !error;
});

/** Everyone let into a brand through an invite link. Team only sees more than their own row. */
export async function getBrandMembers(brandId?: string) {
  const supabase = await createClient();
  if (!(await brandsReady())) {
    // Before the brand update: whoever joined one of a brand's products counts as in that brand.
    const [{ products }, rows] = await Promise.all([getNav(), fetchAll<{ creator_id: string; product_id: string; joined_at: string }>((a, b) =>
      supabase.from("memberships").select("creator_id, product_id, joined_at").order("joined_at").order("creator_id").range(a, b))]);
    const brandOf = new Map(products.map((p) => [p.id, p.brand_id]));
    const seen = new Map<string, { brand_id: string; creator_id: string; joined_at: string }>();
    for (const r of rows) {
      const brand_id = brandOf.get(r.product_id);
      if (!brand_id || (brandId && brand_id !== brandId)) continue;
      if (!seen.has(`${brand_id}|${r.creator_id}`)) seen.set(`${brand_id}|${r.creator_id}`, { brand_id, creator_id: r.creator_id, joined_at: r.joined_at });
    }
    return [...seen.values()];
  }
  return fetchAll<{ brand_id: string; creator_id: string; joined_at: string }>((a, b) => {
    let q = supabase.from("brand_memberships").select("brand_id, creator_id, joined_at");
    if (brandId) q = q.eq("brand_id", brandId);
    return q.order("joined_at").order("creator_id").range(a, b);
  });
}

export type CatalogItem = { product_id: string; brand_id: string; name: string; joined: boolean };
/**
 * For a creator: every live product of the brands they are in, and whether they have picked it.
 * The products table only shows a creator the ones they picked. This is how they see the rest.
 */
export const getCatalog = cache(async (): Promise<CatalogItem[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_catalog");
  // Before the brand update there is nothing more to pick: the catalog is the products they already have.
  const items: CatalogItem[] = error
    ? (await getNav()).products.filter((p) => p.status === "active").map((p) => ({ product_id: p.id, brand_id: p.brand_id, name: p.name, joined: true }))
    : ((data ?? []) as CatalogItem[]);
  return items.sort((a, b) => a.name.localeCompare(b.name));
});

// ---------- numbers ----------
type Scope = { product?: string; brand?: string; from: string | null; to: string | null };
type Raw = { clicks: number | string; dpv: number | string; atc: number | string; purchases: number | string; units: number | string; sales: number | string };
const toTotals = (r: Raw): Totals => ({
  clicks: Number(r.clicks), dpv: Number(r.dpv), atc: Number(r.atc),
  purchases: Number(r.purchases), units: Number(r.units), sales: Number(r.sales),
});

/** Totals per link for a date range. Links with no activity are simply absent. */
export async function getLinkTotals(scope: Scope): Promise<Map<string, Totals>> {
  const supabase = await createClient();
  const rows = await fetchAll<Raw & { link_id: string }>((a, b) =>
    supabase.rpc("link_totals", { p_product: scope.product ?? null, p_brand: scope.brand ?? null, p_from: scope.from, p_to: scope.to })
      .order("link_id").range(a, b));
  return new Map(rows.map((r) => [r.link_id, toTotals(r)]));
}

/** Totals per product for a date range, across everything the person may see. */
export async function getProductTotals(from: string | null, to: string | null): Promise<Map<string, Totals>> {
  const supabase = await createClient();
  const rows = await fetchAll<Raw & { product_id: string }>((a, b) =>
    supabase.rpc("product_totals", { p_from: from, p_to: to }).order("product_id").range(a, b));
  return new Map(rows.map((r) => [r.product_id, toTotals(r)]));
}

/** Totals per day. Pass linkIds to narrow to a filtered set of links. */
export async function getDailyTotals(scope: Scope, linkIds?: string[] | null): Promise<DayRow[]> {
  if (linkIds && linkIds.length === 0) return [];
  const supabase = await createClient();
  const rows = await fetchAll<Raw & { day: string }>((a, b) =>
    supabase.rpc("daily_totals", { p_product: scope.product ?? null, p_brand: scope.brand ?? null, p_from: scope.from, p_to: scope.to, p_links: linkIds ?? null })
      .order("day").range(a, b));
  return rows.map((r) => ({ day: r.day, ...toTotals(r) }));
}

/** Brand Referral Bonus. The database only answers this for the team. */
export async function getBonus(scope: Scope): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bonus_total", { p_product: scope.product ?? null, p_brand: scope.brand ?? null, p_from: scope.from, p_to: scope.to });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** Last day we hold numbers for. Amazon restates recent days, so this is shown next to every total. */
export async function getDataThrough(scope: { product?: string; brand?: string }): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("data_through", { p_product: scope.product ?? null, p_brand: scope.brand ?? null });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

export const totalsFor = (map: Map<string, Totals>, linkId: string) => map.get(linkId) ?? ZERO;

export type AmazonStatus = {
  connected: boolean; app?: "direct" | "partner"; region?: string; advertiser_id?: string | null; advertiser_name?: string | null;
  candidates?: { profileId: string; advertiserId: string; advertiserName: string; countryCode: string }[];
  connected_at?: string; last_sync_at?: string | null; last_sync_status?: string | null; last_sync_rows?: number | null;
};
/** Whether a brand is connected to the Amazon Ads API, and how the last sync went. Never returns the token. */
export async function getAmazonStatus(brandId: string): Promise<AmazonStatus> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("amazon_status", { p_brand: brandId });
  if (error) throw new Error(error.message);
  return (data as AmazonStatus | null) ?? { connected: false };
}

export type ConnectLinkRow = {
  id: string; code: string; created_at: string; expires_at: string;
  used_at: string | null; revoked_at: string | null; last_error: string | null;
};
/** The newest client connect link for a brand, or null. The database only answers this for the team. */
export async function getConnectLink(brandId: string): Promise<ConnectLinkRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("amazon_connect_links")
    .select("id, code, created_at, expires_at, used_at, revoked_at, last_error")
    .eq("brand_id", brandId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  // A database that has not had schema.sql run since this was added simply shows no link.
  if (error) return null;
  return (data as ConnectLinkRow | null) ?? null;
}
