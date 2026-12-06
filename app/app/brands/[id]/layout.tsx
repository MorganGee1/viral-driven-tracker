import { notFound } from "next/navigation";
import { getBrand, getMe } from "@/lib/data";
import { Tabs } from "@/components/app/Tabs";
import { isTeamRole } from "@/lib/util";

export default async function BrandLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = (await getMe())!;
  const brand = await getBrand(id);
  if (!brand) notFound();
  const base = `/app/brands/${id}`;
  return (
    <>
      {isTeamRole(me.role) && (
        <Tabs label={`${brand.name} pages`} tabs={[
          { href: base, label: "Overview", icon: "home", exact: true },
          { href: `${base}/products`, label: "Products", icon: "box" },
          { href: `${base}/creators`, label: "Creators", icon: "people" },
          { href: `${base}/settings`, label: "Settings", icon: "gear" },
        ]} />
      )}
      {children}
    </>
  );
}
