import Link from "next/link";
import { redirect } from "next/navigation";
import { GenLogo, GenNav } from "@/components/generate/GenNav";
import { getGenContext } from "@/lib/generate/server";
import { voiceReady } from "@/lib/generate/voice";

export const dynamic = "force-dynamic";
export const metadata = { title: "Generate", robots: { index: false } };

/** The generator has its own full-width frame (no tracker sidebar): one bar across the top, the work underneath. */
export default async function GenerateLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getGenContext();
  if (!ctx) redirect("/login?next=/generate");
  // Not switched on by the owner: the generator is not shown at all. Back to the tracker.
  if (!ctx.owner && !ctx.budget?.can_use) redirect("/app");
  const { me } = ctx;
  return (
    <div className="app-theme min-h-screen bg-bg">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-bg px-4 lg:gap-6 lg:px-6">
        <GenLogo />
        <GenNav owner={ctx.owner} voice={voiceReady()} />
        <div className="ml-auto flex items-center gap-4 text-sm text-ink-2">
          {ctx.owner && <Link href="/library" className="hidden transition-colors hover:text-ink sm:block">Library</Link>}
          <Link href="/app" className="hidden transition-colors hover:text-ink sm:block">Tracker</Link>
          <div className="hidden items-center gap-2 md:flex">
            {me.avatar_url ? <img src={me.avatar_url} alt="" className="h-7 w-7 rounded-full" /> : <div className="h-7 w-7 rounded-full bg-line-2" />}
            <span className="max-w-40 truncate text-ink">{me.username}</span>
          </div>
          <form action="/auth/signout" method="post"><button className="whitespace-nowrap transition-colors hover:text-ink">Sign out</button></form>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
