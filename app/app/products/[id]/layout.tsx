import { notFound } from "next/navigation";
import { getMe, getNav, getProduct } from "@/lib/data";
import { Page } from "@/components/app/Page";
import { ContextHead } from "@/components/app/Shell";
import { isTeamRole } from "@/lib/util";

export default async function ProductLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getMe())!;
  // A creator only gets a product they picked. Anything else is "not here", whether it exists or not.
  const data = await getProduct(id);
  if (!data) notFound();
  const { product, brand } = data;
  const base = `/app/products/${id}`;
  // the other products of this brand that this person can open: the name at the top jumps between them
  const siblings = (await getNav()).products
    .filter((p) => p.brand_id === brand.id && (p.status === "active" || p.id === id))
    .map((p) => ({ href: `/app/products/${p.id}`, label: p.name }));
  return (
    <>
      <ContextHead title={product.name} kind={product.status === "archived" ? "Archived" : undefined}
        back={{ href: `/app/brands/${brand.id}`, label: brand.name }} siblings={siblings}
        tabs={isTeamRole(me.role) ? [
          { href: base, label: "Overview", exact: true },
          { href: `${base}/creators`, label: "Creators" },
          { href: `${base}/earnings`, label: "Earnings" },
          { href: `${base}/links`, label: "Links" },
          { href: `${base}/settings`, label: "Settings", also: [`${base}/import`] },
        ] : undefined} />
      <Page>
        {product.status === "archived" && <p className="mb-5 rounded-lg border border-line-2 px-4 py-3 text-sm text-ink-2">This product is archived. Creators cannot see it. Its sales stay in the reports.</p>}
        {children}
      </Page>
    </>
  );
}
