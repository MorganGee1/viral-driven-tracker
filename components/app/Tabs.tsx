"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/app/Icon";

/** `also`: other addresses that belong under this tab (a page reached from it). */
export type Tab = { href: string; label: string; icon: IconName; exact?: boolean; also?: string[] };

/** The row of pages under the top bar for a brand or a product. Scrolls sideways on a phone. */
export function Tabs({ tabs, label }: { tabs: Tab[]; label: string }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="border-b border-line">
      <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 md:justify-center md:px-8">
        {tabs.map((t) => {
          const active = (t.exact ? path === t.href : path === t.href || path.startsWith(`${t.href}/`)) || !!t.also?.some((a) => path.startsWith(a));
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-3.5 text-[15px] transition-colors ${active ? "border-accent text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}>
              <Icon name={t.icon} className={active ? "text-accent" : ""} />
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
