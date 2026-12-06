import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAmazonStatus, getBrand, getConnectLink, getMe } from "@/lib/data";
import { appConfigured, asApp } from "@/lib/amazon";
import { getOrigin } from "@/lib/origin";
import { updateBrand } from "@/lib/actions";
import { AmazonConnection } from "@/components/app/AmazonConnection";
import { Flash } from "@/components/app/Flash";
import { Page } from "@/components/app/Page";
import { isTeamRole } from "@/lib/util";

/** The brand's own settings: its name and marketplace, and the one Amazon connection all its products share. */
export default async function BrandSettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = (await getMe())!;
  if (!isTeamRole(me.role)) redirect(`/app/brands/${id}`);
  const brand = await getBrand(id);
  if (!brand) notFound();
  const back = `/app/brands/${id}/settings`;
  const [amazon, connectLink, origin] = await Promise.all([
    getAmazonStatus(id),
    // the connect link only matters when the app this brand connects through has its keys on the site
    appConfigured(asApp(brand.amazon_app)) ? getConnectLink(id) : null,
    getOrigin(),
  ]);
  return (
    <Page width="max-w-3xl" className="space-y-5">
      <Flash ok={sp.ok} error={sp.error} />
      <form action={updateBrand} className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-xl font-medium">General</h2>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="back" value={back} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px]">
          <label className="block"><span className="label mb-1.5 block">Brand name</span>
            <input name="name" required maxLength={80} defaultValue={brand.name} className="input" /></label>
          <label className="block"><span className="label mb-1.5 block">Marketplace</span>
            <select name="marketplace" className="select" defaultValue={brand.marketplace}>
              {["US", "UK", "CA", "DE", "FR", "IT", "ES"].map((mk) => <option key={mk} value={mk}>{mk}</option>)}
            </select></label>
        </div>
        <button className="btn-ghost">Save brand</button>
      </form>

      <AmazonConnection brand={brand} amazon={amazon} connectLink={connectLink} origin={origin} back={back} />

      <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5 sm:p-6">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-xl font-medium">Who can see {brand.name}</h2>
          <p className="mt-1 text-sm text-ink-2">Team members see every brand. Creators see this one only after they join through its invite link, and then only their own links and numbers.</p>
        </div>
        <Link href="/app/team" className="btn-ghost">Team</Link>
        <Link href={`/app/brands/${id}/creators?invite=1`} className="btn-ghost">Invite links</Link>
      </div>
    </Page>
  );
}
