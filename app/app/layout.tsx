import { redirect } from "next/navigation";
import { getMe, getNav } from "@/lib/data";
import { Rail, TopBar } from "@/components/app/Shell";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABEL, isTeamRole } from "@/lib/util";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/login");
  // What the database lets this person see: every brand and product for the team, and for a creator the
  // brands they were invited into and the products they picked.
  const { brands, products } = await getNav();
  const team = isTeamRole(me.role);
  // The generator link only shows to people the owner has switched on (and to the owner). If the generator's
  // tables are not there yet the question simply comes back empty and the link stays hidden.
  const { data: canGenerate } = await (await createClient()).rpc("gen_can_use");
  const generator = canGenerate === true;
  const navBrands = brands.map((b) => ({ id: b.id, name: b.name, marketplace: b.marketplace }));
  const navProducts = products.map((p) => ({ id: p.id, brand_id: p.brand_id, name: p.name, status: p.status }));
  return (
    <div className="app-theme min-h-screen bg-bg">
      <Rail brands={navBrands} products={navProducts} isTeam={team} showGenerator={generator} />
      <div className="flex min-h-screen min-w-0 flex-col md:pl-[68px]">
        <TopBar brands={navBrands} products={navProducts} isTeam={team} showGenerator={generator}
          me={{ username: me.username, avatar_url: me.avatar_url, roleLabel: ROLE_LABEL[me.role] }} />
        <main className="flex-1 overflow-x-clip">{children}</main>
      </div>
    </div>
  );
}
