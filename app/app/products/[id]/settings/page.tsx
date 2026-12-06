import Link from "next/link";
import { redirect } from "next/navigation";
import { getAmazonStatus, getLinks, getMe, getProduct } from "@/lib/data";
import { linktwinConfigured } from "@/lib/linktwin";
import { addPage, makeDeepLinks, setDeepLinks, setPageArchived, setProductStatus, updatePage, updateProduct } from "@/lib/actions";
import { Flash } from "@/components/app/Flash";
import { copyUrl, isTeamRole, takesDeepLink } from "@/lib/util";

export default async function Settings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const me = (await getMe())!;
  if (!isTeamRole(me.role)) redirect(`/app/products/${id}`);
  const { product, brand, pages } = (await getProduct(id))!;
  const [links, amazon] = await Promise.all([getLinks({ product: id }), getAmazonStatus(brand.id)]);
  const back = `/app/products/${id}/settings`;
  const used = (pageId: string) => links.filter((l) => l.page_id === pageId).length;
  const deepReady = linktwinConfigured();
  const pageUrl = new Map(pages.map((p) => [p.id, p.url]));
  // a TikTok link is never given a deep link, so it is not counted as waiting for one (one that already has one still counts)
  const tracked = links.filter((l) => !l.archived_at && l.amazon_tag && (takesDeepLink(l.platform) || l.deep_id));
  const tiktok = links.filter((l) => !l.archived_at && !takesDeepLink(l.platform) && !l.deep_url).length;
  const deepMissing = tracked.filter((l) => !l.deep_url || l.deep_dest !== copyUrl(false, l, pageUrl.get(l.page_id) ?? "").plain).length;

  return (
    <div className="max-w-3xl space-y-4">
      <Flash ok={sp.ok} error={sp.error} />

      <form action={updateProduct} className="card space-y-3 p-5">
        <div className="label">Product name</div>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
        <div className="flex gap-2">
          <input name="name" required maxLength={80} defaultValue={product.name} className="input" aria-label="Product name" />
          <button className="btn-ghost shrink-0">Rename</button>
        </div>
      </form>

      <div className="card space-y-3 p-5">
        <div className="label">Amazon pages</div>
        <p className="text-sm text-ink-2">The Amazon addresses creators can point a link at. They pick from this list and cannot type their own.</p>
        {pages.map((p) => (
          <div key={p.id} className={`rounded-lg border border-line bg-panel-2 p-3 ${p.archived_at ? "opacity-60" : ""}`}>
            <form action={updatePage} className="grid grid-cols-1 gap-2 sm:grid-cols-[180px_1fr_auto]">
              <input type="hidden" name="id" value={p.id} /><input type="hidden" name="product_id" value={id} /><input type="hidden" name="back" value={back} />
              <input name="name" required maxLength={80} defaultValue={p.name} className="input" aria-label="Amazon page name" />
              <input name="url" required defaultValue={p.url} className="input font-mono text-xs" aria-label="Amazon address" />
              <button className="btn-ghost">Save</button>
            </form>
            <form action={setPageArchived} className="mt-2 flex items-center gap-3">
              <input type="hidden" name="id" value={p.id} /><input type="hidden" name="product_id" value={id} /><input type="hidden" name="back" value={back} />
              <input type="hidden" name="archived" value={p.archived_at ? "0" : "1"} />
              <button className="num text-[13px] text-ink-3 underline-offset-2 hover:text-ink hover:underline">{p.archived_at ? "Restore" : "Remove from list"}</button>
              <span className="num text-[13px] text-ink-3">{used(p.id)} {used(p.id) === 1 ? "link uses" : "links use"} this page{p.archived_at ? " · removed, creators cannot pick it" : ""}</span>
            </form>
          </div>
        ))}
        {pages.length === 0 && <div className="num text-[13px] text-amber">No Amazon page yet. Creators cannot make links until there is one.</div>}
        <form action={addPage} className="grid grid-cols-1 gap-2 rounded-lg border border-dashed border-line-2 p-3 sm:grid-cols-[180px_1fr_auto]">
          <input type="hidden" name="product_id" value={id} /><input type="hidden" name="back" value={back} />
          <input name="name" required maxLength={80} placeholder="Name, e.g. Mascara" className="input" aria-label="New Amazon page name" />
          <input name="url" required placeholder="https://www.amazon.com/dp/B0XXXXXXXX" className="input font-mono text-xs" aria-label="New Amazon address" />
          <button className="btn-primary">Add page</button>
        </form>
        <p className="num text-[13px] leading-relaxed text-ink-3">Changing an address changes where every link made for that page goes, including ones already posted. Removing a page only hides it from the list. Links already made for it keep working.</p>
      </div>

      <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-3">
            <div className="label">Amazon connection</div>
            {amazon.connected && amazon.advertiser_id ? <span className="pill-live">connected</span>
              : brand.tag_template ? <span className="pill-live">tags automatic</span>
              : <span className="pill border-amber/40 text-amber">not connected</span>}
          </div>
          <p className="mt-1 text-sm text-ink-2">
            One Amazon connection covers every product of {brand.name}, so it is set up in {brand.name}&apos;s Settings: connect, client connect link, sync and tag template.
          </p>
        </div>
        <Link href={`/app/brands/${brand.id}/settings#amazon`} className={amazon.connected ? "btn-ghost" : "btn-primary"}>Open {brand.name}&apos;s Amazon connection</Link>
      </div>

      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="label">Deep links</div>
          {product.deep_links ? <span className="pill-live">on</span> : <span className="pill-muted">off</span>}
        </div>
        <p className="text-sm leading-relaxed text-ink-2">
          A deep link opens the Amazon app on a phone, where the shopper is already signed in, instead of the browser inside Instagram or TikTok.
          With this on, every tracked Instagram, Facebook and other link of {product.name} gets one through LinkTwin and creators copy that. The plain Amazon link stays available as a fallback.
          TikTok links are left out: a deep link cannot be used there, so a new TikTok link is always the plain Amazon link{tiktok > 0 ? ` (${tiktok} of them here)` : ""}. TikTok links that already had a deep link keep it.
        </p>
        {!deepReady ? (
          <p className="num text-[13px] leading-relaxed text-amber">LinkTwin is not set up on this site yet. Add LINKTWIN_API_KEY in Vercel, redeploy, then switch this on.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <form action={setDeepLinks}>
              <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
              <input type="hidden" name="on" value={product.deep_links ? "0" : "1"} />
              <button className={product.deep_links ? "btn-ghost" : "btn-primary"}>{product.deep_links ? "Switch deep links off" : "Switch deep links on"}</button>
            </form>
            {product.deep_links && deepMissing > 0 && (
              <form action={makeDeepLinks}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
                <button className="btn-primary">Make {deepMissing} missing deep {deepMissing === 1 ? "link" : "links"}</button>
              </form>
            )}
          </div>
        )}
        <p className="num text-[13px] leading-relaxed text-ink-3">
          {product.deep_links
            ? `${tracked.length - deepMissing} of ${tracked.length} tracked links that can take a deep link have one. Links with no Amazon tag yet get theirs when the tag is attached.`
            : "Switching this off later does not break deep links creators have already posted."}
        </p>
      </div>

      <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
        <div className="min-w-0 flex-1 basis-64">
          <div className="label">Import a report by hand</div>
          <p className="mt-1 text-sm text-ink-2">Only needed while {brand.name} is not connected to Amazon Ads, or as a backup. Upload an Amazon Attribution report and its numbers are matched to the links.</p>
        </div>
        <Link href={`/app/products/${id}/import`} className="btn-ghost">Import report</Link>
      </div>

      <form action={setProductStatus} className="card flex flex-wrap items-center gap-3 p-5">
        <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={back} />
        <input type="hidden" name="status" value={product.status === "archived" ? "active" : "archived"} />
        <div className="min-w-0 flex-1 basis-64">
          <div className="label">{product.status === "archived" ? "This product is archived" : "Archive this product"}</div>
          <p className="mt-1 text-sm text-ink-2">{product.status === "archived" ? "Creators cannot see it. Bring it back any time." : "Hides it from creators. Nothing is deleted and its sales stay in the reports."}</p>
        </div>
        <button className={product.status === "archived" ? "btn-primary" : "btn-danger"}>{product.status === "archived" ? "Make live again" : "Archive product"}</button>
      </form>
    </div>
  );
}
