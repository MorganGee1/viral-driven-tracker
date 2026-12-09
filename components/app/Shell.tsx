"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/app/Icon";
import { MARK } from "@/lib/site";

type NavBrand = { id: string; name: string };
type NavProduct = { id: string; brand_id: string };
type Me = { username: string; avatar_url: string | null; roleLabel: string };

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
 * The bar across the top of every page: Home, then every brand you can see, by name. One press to move
 * between brands, on a phone as well (the row slides sideways). Your account sits at the right.
 */
export function TopBar({ brands, products, me, isTeam, showGenerator, showLibrary = false }: { brands: NavBrand[]; products: NavProduct[]; me: Me; isTeam: boolean; showGenerator: boolean; showLibrary?: boolean }) {
  const path = usePathname();
  const account = useMenu();
  const m = path.match(/^\/app\/(brands|products)\/([0-9a-f-]{36})/i);
  const here = m?.[1] === "brands" ? m[2] : m?.[1] === "products" ? products.find((p) => p.id === m[2])?.brand_id ?? null : null;
  const item = (on: boolean) => `shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[15px] transition-colors ${on ? "bg-panel-2 font-medium text-ink" : "text-ink-2 hover:bg-panel hover:text-ink"}`;
  const row = "flex items-center gap-3 rounded-lg px-2.5 py-2 text-[15px] text-ink-2 transition-colors hover:bg-panel-2 hover:text-ink";
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 md:px-8">
        <Link href="/app" aria-label="Home" className="-ml-1 mr-1 flex shrink-0 items-center gap-2 rounded-lg p-1">
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="text-accent"><path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d={MARK} /></svg>
        </Link>
        <nav aria-label="Brands" className="-my-1 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
          <Link href="/app" className={item(path === "/app")} aria-current={path === "/app" ? "page" : undefined}>Home</Link>
          {brands.map((b) => (
            <Link key={b.id} href={`/app/brands/${b.id}`} className={item(here === b.id)} aria-current={here === b.id ? "page" : undefined}>{b.name}</Link>
          ))}
          {isTeam && <Link href="/app?new=1#new-brand" className={`${item(false)} flex items-center gap-1.5 text-ink-3`}><Icon name="plus" size={14} />Brand</Link>}
        </nav>
        <div ref={account.ref} className="relative shrink-0">
          <button type="button" onClick={() => account.setOpen(!account.open)} aria-expanded={account.open} aria-haspopup="menu"
            className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-1 transition-colors hover:bg-panel sm:pr-2">
            {me.avatar_url ? <img src={me.avatar_url} alt="" className="h-8 w-8 rounded-full" /> : <span className="flex h-8 w-8 items-center justify-center rounded-full bg-panel-2 text-sm font-medium">{me.username.slice(0, 1).toUpperCase()}</span>}
            <span className="hidden max-w-32 truncate text-[15px] sm:block">{me.username}</span>
            <Icon name="chevron" size={14} className="hidden text-ink-3 sm:block" />
          </button>
          {account.open && (
            <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-line-2 bg-panel p-2 shadow-[0_16px_48px_rgb(0_0_0/0.55)]">
              <div className="px-2.5 pb-2 pt-1">
                <div className="truncate text-[15px] font-medium">{me.username}</div>
                <div className="text-[13px] text-ink-3">{me.roleLabel}</div>
              </div>
              {isTeam && <Link href="/app/team" className={row}><Icon name="people" />Team</Link>}
              {showGenerator && <Link href="/generate" className={row}><Icon name="chart" />Generator</Link>}
              {showLibrary && <Link href="/library" className={row}><Icon name="play" />Library</Link>}
              <form action="/auth/signout" method="post"><button className={`${row} w-full`}><Icon name="out" />Sign out</button></form>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export type Tab = { href: string; label: string; exact?: boolean; also?: string[] };

/**
 * The heading of a brand or a product: its name, where it sits, and its pages.
 * `back` is the way up (a product's brand). `siblings` turns the name into a list to jump between
 * (the other products of the same brand).
 */
export function ContextHead({ title, kind, back, siblings, tabs }: {
  title: string; kind?: string;
  back?: { href: string; label: string };
  siblings?: { href: string; label: string }[];
  tabs?: Tab[];
}) {
  const path = usePathname();
  const jump = useMenu();
  const many = !!siblings && siblings.length > 1;
  return (
    <div className="border-b border-line">
      <div className="mx-auto max-w-6xl px-4 pt-5 md:px-8 md:pt-7">
        {back && <Link href={back.href} className="text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline">{back.label}</Link>}
        <div ref={jump.ref} className="relative flex flex-wrap items-center gap-x-3 gap-y-1">
          {many ? (
            <button type="button" onClick={() => jump.setOpen(!jump.open)} aria-expanded={jump.open} aria-haspopup="menu" className="-ml-1.5 flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-panel">
              <span className="truncate text-2xl font-medium md:text-[28px] md:leading-9">{title}</span>
              <Icon name="chevron" size={18} className="text-ink-3" />
            </button>
          ) : <span className="truncate text-2xl font-medium md:text-[28px] md:leading-9">{title}</span>}
          {kind && <span className="pill-muted">{kind}</span>}
          {many && jump.open && (
            <div role="menu" className="absolute left-0 top-full z-40 mt-2 max-h-[60vh] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line-2 bg-panel p-2 shadow-[0_16px_48px_rgb(0_0_0/0.55)]">
              {siblings!.map((s) => (
                <Link key={s.href} href={s.href} className={`block truncate rounded-lg px-2.5 py-2 text-[15px] transition-colors hover:bg-panel-2 hover:text-ink ${path.startsWith(s.href) ? "bg-panel-2 text-ink" : "text-ink-2"}`}>{s.label}</Link>
              ))}
            </div>
          )}
        </div>
        {tabs?.length ? (
          <nav aria-label={`${title} pages`} className="-mx-1 mt-4 flex gap-5 overflow-x-auto px-1">
            {tabs.map((t) => {
              const active = (t.exact ? path === t.href : path === t.href || path.startsWith(`${t.href}/`)) || !!t.also?.some((a) => path.startsWith(a));
              return (
                <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
                  className={`-mb-px shrink-0 border-b-2 pb-3 text-[15px] transition-colors ${active ? "border-accent font-medium text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}>
                  {t.label}
                </Link>
              );
            })}
          </nav>
        ) : <div className="h-5" />}
      </div>
    </div>
  );
}
