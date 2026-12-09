import Link from "next/link";
import { Flash } from "@/components/app/Flash";
import { libraryLock, libraryUnlock } from "@/lib/library/actions";
import { SOURCE_NAME, parseLink } from "@/lib/library/links";
import type { Access } from "@/lib/library/server";

/* The mark: a film on a shelf. A frame with a play triangle cut out, and the edge of the next one above it. */
const MARK = "M6.5 3h11a.9.9 0 0 1 0 1.8h-11a.9.9 0 0 1 0-1.8ZM5 7h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3Zm4.9 3.9v6.2a.55.55 0 0 0 .85.46l4.8-3.1a.55.55 0 0 0 0-.92l-4.8-3.1a.55.55 0 0 0-.85.46Z";

export function LibraryLogo() {
  return (
    <Link href="/library" className="flex shrink-0 items-center gap-2">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden className="shrink-0 text-accent">
        <path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d={MARK} />
      </svg>
      <span className="hidden whitespace-nowrap text-base font-medium sm:inline">Viral Driven <span className="text-ink-3">Library</span></span>
    </Link>
  );
}

/**
 * The bar across the top of every library page, and the column under it.
 * The owner gets the way back to the tracker. Someone who came in with the password gets a Lock button.
 */
export function Frame({ access, q, ok, error, children }: { access: Access; q?: string; ok?: string; error?: string; children: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-bg">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:px-8">
          <LibraryLogo />
          {access.ok && (
            <form action="/library" method="get" role="search" className="ml-auto min-w-0 flex-1 sm:max-w-xs">
              <input type="search" name="q" defaultValue={q ?? ""} placeholder="Search videos" aria-label="Search videos" maxLength={80}
                className="input h-9 py-0" />
            </form>
          )}
          <div className={`flex shrink-0 items-center gap-4 text-sm text-ink-2 ${access.ok ? "" : "ml-auto"}`}>
            {access.owner ? (
              <Link href="/app" className="transition-colors hover:text-ink">Tracker</Link>
            ) : access.ok ? (
              <form action={libraryLock}><button className="transition-colors hover:text-ink">Lock</button></form>
            ) : null}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <Flash ok={ok} error={error} />
        {children}
      </main>
    </>
  );
}

/** What someone without a pass sees, on any library address. `next` is the page they were after. */
export function LockScreen({ access, next, error }: { access: Access; next: string; error?: string }) {
  const open = access.installed && access.hasPassword;
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 max-w-6xl items-center px-4 md:px-8"><LibraryLogo /></div>
      </header>
      <main className="mx-auto max-w-sm px-4 pb-20 pt-16">
        <div className="card p-8">
          <div className="label">Private library</div>
          {open ? (
            <>
              <h1 className="mt-2 text-2xl font-medium">Type the password</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">Whoever sent you this link has it.</p>
              <form action={libraryUnlock} className="mt-6 space-y-3">
                <input type="hidden" name="next" value={next} />
                <input type="password" name="password" required autoFocus autoComplete="current-password" maxLength={200}
                  aria-label="Password" placeholder="Password" className="input" />
                {error && <p role="alert" className="text-sm text-rose">{error}</p>}
                <button className="btn-primary w-full">Open the library</button>
              </form>
            </>
          ) : access.owner && !access.installed ? (
            <>
              <h1 className="mt-2 text-2xl font-medium">The library is not set up yet</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">
                Its database tables are missing, or the server key is. In Supabase, open the SQL Editor, paste all of{" "}
                <span className="font-mono text-ink">supabase/2026-12-09-library.sql</span> and run it. Check{" "}
                <span className="font-mono text-ink">SUPABASE_SERVICE_ROLE_KEY</span> is set in Vercel. Then reload this page.
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-2 text-2xl font-medium">Not open yet</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">There is nothing to watch here yet. Come back once you have been sent a password.</p>
            </>
          )}
        </div>
        <p className="mt-5 text-center text-[13px] text-ink-3">
          Your library? <Link href="/login?next=/library" className="text-ink-2 underline underline-offset-4 hover:text-ink">Sign in with Discord</Link>
        </p>
      </main>
    </>
  );
}

/** The film itself. A host the library knows plays inside the page. Anything else gets a button out. */
export function Player({ url, title }: { url: string; title: string }) {
  const link = parseLink(url);
  if (link?.embed) {
    return (
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
        <iframe src={link.embed} title={title} className="absolute inset-0 h-full w-full border-0"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      </div>
    );
  }
  if (link?.source === "file") {
    return <video src={link.url} controls playsInline preload="metadata" className="aspect-video w-full rounded-xl bg-black" />;
  }
  return (
    <div className="card flex aspect-video w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="max-w-sm text-sm leading-relaxed text-ink-2">This one cannot play inside the library. It opens on its own page.</p>
      {link && <a href={link.url} target="_blank" rel="noopener noreferrer" className="btn-primary">Open the video</a>}
    </div>
  );
}

/** "Loom", "YouTube": where a video is hosted, from its link. */
export function sourceOf(url: string): string {
  const link = parseLink(url);
  return link ? SOURCE_NAME[link.source] : "Link";
}
