import { notFound } from "next/navigation";
import { getMe, getProduct } from "@/lib/data";
import { Page } from "@/components/app/Page";
import { Tabs } from "@/components/app/Tabs";
import { isTeamRole } from "@/lib/util";

export default async function ProductLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getMe())!;
  // A creator only gets a product they picked. Anything else is "not here", whether it exists or not.
  const data = await getProduct(id);
  if (!data) notFound();
  const { product } = data;
  const base = `/app/products/${id}`;
  return (
    <>
      {isTeamRole(me.role) && (
        <Tabs label={`${product.name} pages`} tabs={[
          { href: base, label: "Overview", icon: "home", exact: true },
          { href: `${base}/creators`, label: "Creators", icon: "people" },
          { href: `${base}/earnings`, label: "Earnings", icon: "money" },
          { href: `${base}/links`, label: "Links", icon: "link" },
          { href: `${base}/settings`, label: "Settings", icon: "gear", also: [`${base}/import`] },
        ]} />
      )}
      <Page>
        {product.status === "archived" && <p className="mb-5 rounded-xl border border-line-2 px-4 py-3 text-sm text-ink-2">This product is archived. Creators cannot see it. Its sales stay in the reports.</p>}
        {children}
      </Page>
    </>
  );
}
