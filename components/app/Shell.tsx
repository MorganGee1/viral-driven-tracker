"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/app/Icon";
import { MARK } from "@/lib/site";
import { initials } from "@/lib/util";

type NavBrand = { id: string; name: string; marketplace: string };
type NavProduct = { id: string; brand_id: string; name: string; status: "active" | "archived" };
type Me = { username: string; avatar_url: string | null; roleLabel: string };

/** Which brand and product the address is about, so the rail and the top bar can show where you are. */
function useWhere(brands: NavBrand[], products: NavProduct[]) {
  const path = usePathname();
  const m = path.match(/^\/app\/(brands|products)\/([0-9a-f-]{36})/i);
  const product = m?.[1] === "products" ? products.find((p) => p.id === m[2]) ?? null : null;
  const brandId = m?.[1] === "brands" ? m[2] : product?.brand_id ?? null;
  const brand = brandId ? brands.find((b) => b.id === brandId) ?? null : null;
  return { path, brand, product };
}

function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0 text-accent">
      <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d={MARK} />
    </svg>
  );
}

/**
 * The strip down the left on a computer: Home, then one tile per brand you can see.
 * It is narrow until the pointer (or the keyboard) is on it, then it opens to show the names.
 */
export function Rail({ brands, products, isTeam, showGenerator }: { brands: NavBrand[]; products: NavProduct[]; isTeam: boolean; showGenerator: boolean }) {
  const { path, brand } = useWhere(brands, products);
  const row = "flex h-12 items-center gap-3 rounded-xl px-1.5 text-[15px] text-ink-2 transition-colors hover:bg-panel-2 hover:text-ink";
  const name = "truncate opacity-0 transition-opacity delay-100 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100";
  const ring = (on: boolean) => (on ? "outline outline-2 outline-offset-2 outline-accent" : "");
  return (
    <aside className="group/rail fixed inset-y-0 left-0 z-40 hidden w-[68px] md:block">
      <nav aria-label="Brands"
        className="flex h-full w-[68px] flex-col gap-1 overflow-hidden border-r border-line bg-panel p-2.5 transition-[width] delay-100 duration-200 group-hover/rail:w-64 group-hover/rail:shadow-[8px_0_32px_rgb(0_0_0/0.45)] group-focus-within/rail:w-64">
        <Link href="/app" className={row} aria-current={path === "/app" ? "page" : undefined}>
          <span className={`tile h-9 w-9 ${ring(path === "/app")}`}><Mark /></span>
          <span className={name}>Home</span>
        </Link>
        <div className="mx-1.5 my-1.5 border-t border-line" />
        <div className="-mx-1 flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-1 py-0.5">
          {brands.map((b) => (
            <Link key={b.id} href={`/app/brands/${b.id}`} className={row} aria-current={brand?.id === b.id ? "page" : undefined} title={b.name}>
              <span className={`tile h-9 w-9 ${brand?.id === b.id ? "text-accent" : ""} ${ring(brand?.id === b.id)}`}>{initials(b.name)}</span>
              <span className={name}>{b.name}</span>
            </Link>
          ))}
          {isTeam && (
            <Link href="/app?new=1#new-brand" className={row} title="Add a brand">
              <span className="tile h-9 w-9 border border-dashed border-line-2 bg-transparent text-ink-3"><Icon name="plus" size={16} /></span>
              <span className={name}>Add a brand</span>
            </Link>
          )}
        </div>
        {isTeam && (
          <Link href="/app/team" className={row} aria-current={path.startsWith("/app/team") ? "page" : undefined} title="Team">
            <span className={`tile h-9 w-9 ${ring(path.startsWith("/app/team"))}`}><Icon name="people" /></span>
            <span className={name}>Team</span>
          </Link>
        )}
        {showGenerator && (
          <Link href="/generate" className={row} title="Generator">
            <span className="tile h-9 w-9"><Icon name="chart" /></span>
            <span className={name}>Generator</span>
          </Link>
        )}
      </nav>
    </aside>
  );
}

/** Closes a menu when you click away from it, press Escape or move to another page. */
function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return { open, setOpen, ref };
}

/**
 * The bar across the top: where you are (press it to jump to a brand or product), and your account.
 * On a phone this is the whole navigation, because the rail is hidden.
 */
export function TopBar({ brands, products, me, isTeam, showGenerator }: { brands: NavBrand[]; products: NavProduct[]; me: Me; isTeam: boolean; showGenerator: boolean }) {
  const { path, brand, product } = useWhere(brands, products);
  const jump = useMenu();
  const account = useMenu();
  const title = product?.name ?? brand?.name ?? (path.startsWith("/app/team") ? "Team" : "Home");
  const sub = product ? brand?.name : brand ? "Brand" : null;
  const here = brand ? products.filter((p) => p.brand_id === brand.id && p.status === "active") : [];
  const item = "flex items-center gap-3 rounded-xl px-2 py-2 text-[15px] text-ink-2 transition-colors hover:bg-panel-2 hover:text-ink";
  const on = "bg-panel-2 text-ink";
  const head = "px-2 pb-1 pt-3 text-xs text-ink-3";

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-8">
        <div ref={jump.ref} className="relative min-w-0">
          <button type="button" onClick={() => jump.setOpen(!jump.open)} aria-expanded={jump.open} aria-haspopup="menu"
            className="-ml-2 flex min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-panel">
            <span className={`tile h-10 w-10 ${product || brand ? "bg-ink text-bg" : ""}`}>
              {product ? initials(product.name) : brand ? initials(brand.name) : path.startsWith("/app/team") ? <Icon name="people" /> : <Mark />}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-lg font-medium leading-6">{title}</span>
              {sub && <span className="block truncate text-[13px] leading-4 text-ink-3">{sub}</span>}
            </span>
            <Icon name="chevrons" size={16} className="text-ink-3" />
          </button>
          {jump.open && (
            <div role="menu" className="absolute left-0 top-full z-50 mt-2 max-h-[70vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line-2 bg-panel p-2 shadow-[0_16px_48px_rgb(0_0_0/0.55)]">
              <Link href="/app" className={`${item} ${path === "/app" ? on : ""}`}><span className="tile h-8 w-8"><Mark size={18} /></span>Home</Link>
              {brand && here.length > 0 && (
                <>
                  <div className={head}>{isTeam ? `Products of ${brand.name}` : `Your ${brand.name} products`}</div>
                  {here.map((p) => (
                    <Link key={p.id} href={`/app/products/${p.id}`} className={`${item} ${product?.id === p.id ? on : ""}`}>
                      <span className="tile h-8 w-8 text-xs">{initials(p.name)}</span><span className="truncate">{p.name}</span>
                    </Link>
                  ))}
                </>
              )}
              <div className={head}>{brands.length ? "Brands" : isTeam ? "No brands yet" : "No brands yet. Open your invite link to join one."}</div>
              {brands.map((b) => (
                <Link key={b.id} href={`/app/brands/${b.id}`} className={`${item} ${brand?.id === b.id && !product ? on : ""}`}>
                  <span className="tile h-8 w-8 text-xs">{initials(b.name)}</span><span className="truncate">{b.name}</span>
                  <span className="ml-auto text-xs text-ink-3">{b.marketplace}</span>
                </Link>
              ))}
              {isTeam && (
                <Link href="/app?new=1#new-brand" className={item}><span className="tile h-8 w-8 border border-dashed border-line-2 bg-transparent text-ink-3"><Icon name="plus" size={14} /></span>Add a brand</Link>
              )}
            </div>
          )}
        </div>

        <div ref={account.ref} className="relative shrink-0">
          <button type="button" onClick={() => account.setOpen(!account.open)} aria-expanded={account.open} aria-haspopup="menu"
            className="flex items-center gap-2.5 rounded-full border border-line bg-panel py-1 pl-1 pr-1 transition-colors hover:border-line-2 sm:pr-3">
            {me.avatar_url ? <img src={me.avatar_url} alt="" className="h-8 w-8 rounded-full" /> : <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-sm font-semibold text-bg">{me.username.slice(0, 1).toUpperCase()}</span>}
            <span className="hidden max-w-32 truncate text-[15px] sm:block">{me.username}</span>
            <Icon name="chevron" size={14} className="hidden text-ink-3 sm:block" />
          </button>
          {account.open && (
            <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-line-2 bg-panel p-2 shadow-[0_16px_48px_rgb(0_0_0/0.55)]">
              <div className="px-2 pb-2 pt-1">
                <div className="truncate text-[15px] font-medium">{me.username}</div>
                <div className="text-[13px] text-ink-3">{me.roleLabel}</div>
              </div>
              {isTeam && <Link href="/app/team" className={item}><Icon name="people" />Team</Link>}
              {showGenerator && <Link href="/generate" className={item}><Icon name="chart" />Generator</Link>}
              <form action="/auth/signout" method="post">
                <button className={`${item} w-full`}><Icon name="out" />Sign out</button>
              </form>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
