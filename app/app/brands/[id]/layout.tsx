import { notFound } from "next/navigation";
import { getBrand, getMe } from "@/lib/data";
import { ContextHead } from "@/components/app/Shell";
import { isTeamRole } from "@/lib/util";

export default async function BrandLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getMe())!;
  const brand = await getBrand(id);
  if (!brand) notFound();
  const base = `/app/brands/${id}`;
  return (
    <>
      <ContextHead title={brand.name} kind={brand.marketplace}
        tabs={isTeamRole(me.role) ? [
          { href: base, label: "Overview", exact: true },
          { href: `${base}/products`, label: "Products" },
          { href: `${base}/creators`, label: "Creators" },
          { href: `${base}/settings`, label: "Settings" },
        ] : undefined} />
      {children}
    </>
  );
}
