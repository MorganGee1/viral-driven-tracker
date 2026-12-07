"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/* The mark: a frame with a play triangle cut out of it, in the one accent colour. */
const MARK = "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm3.75 5.1v7.8a.6.6 0 0 0 .92.5l6.1-3.9a.6.6 0 0 0 0-1l-6.1-3.9a.6.6 0 0 0-.92.5Z";

export function GenLogo() {
  return (
    <Link href="/generate" className="flex items-center gap-2">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="shrink-0 text-accent">
        <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d={MARK} />
      </svg>
      <span className="hidden whitespace-nowrap text-base font-medium sm:inline">Viral Driven <span className="text-ink-3">Generate</span></span>
    </Link>
  );
}

/** `owner`: the spend and access page is the owner's only. `voice`: the Voice tab shows once changing voices is switched on. */
export function GenNav({ owner, voice }: { owner: boolean; voice: boolean }) {
  const path = usePathname();
  // `short` is what a phone shows, where the full label would wrap
  const item = (href: string, label: string, short = label) => {
    const active = href === "/generate" ? path === "/generate" : path.startsWith(href);
    return (
      <Link key={href} href={href} aria-current={active ? "page" : undefined} aria-label={label}
        className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors ${active ? "bg-panel-2 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink"}`}>
        <span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span>
      </Link>
    );
  };
  return (
    <nav className="flex items-center gap-1" aria-label="Generator">
      {item("/generate", "Create")}
      {voice && item("/generate/voice", "Voice")}
      {owner && item("/generate/team", "Spend and access", "Spend")}
    </nav>
  );
}
