import Link from "next/link";
import { redirect } from "next/navigation";
import { DiscordButton } from "@/components/app/DiscordButton";
import { GenLogo } from "@/components/generate/GenNav";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Generator invite", robots: { index: false } };
export const dynamic = "force-dynamic";

const REASONS: Record<string, string> = {
  off: "This invite link has been switched off. Ask whoever sent it for a new one.",
  expired: "This invite link has expired. Ask whoever sent it for a new one.",
  full: "This invite link has been used the maximum number of times. Ask for a new one.",
  paused: "Your access to the generator has been paused. Ask your manager to switch you back on.",
  not_found: "This invite link does not exist. Check you copied the whole link.",
  no_profile: "Your account is still being set up. Wait a few seconds and open the invite link again.",
  failed: "Something went wrong letting you in. Open the invite link again.",
};

/** What someone sees when they open a generator invite link. Signed in already: straight through. */
export default async function JoinGenerator({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ error?: string }> }) {
  const { code } = await params;
  const sp = await searchParams;
  const configured = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let preview = { found: false, open: false };
  let signedIn = false;
  if (configured && /^[a-z0-9]{6,40}$/i.test(code)) {
    const supabase = await createClient();
    const [{ data }, { data: { user } }] = await Promise.all([supabase.rpc("gen_invite_preview", { p_code: code }), supabase.auth.getUser()]);
    if (data) preview = data as typeof preview;
    signedIn = !!user;
  }
  // signed in already: go straight through (someone who is already switched on gets in even if the link is now off)
  if (preview.found && signedIn && !sp.error) redirect(`/join/generate/${code}/accept`);

  const problem = sp.error ? REASONS[sp.error] ?? REASONS.failed : !preview.found ? REASONS.not_found : !preview.open ? REASONS.off : null;
  return (
    <div className="app-theme flex min-h-screen flex-col bg-bg">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5"><GenLogo /></div>
      <div className="flex flex-1 items-center justify-center px-5 pb-20">
        <div className="card w-full max-w-md p-8">
          {problem ? (
            <>
              <div className="label">Invite link</div>
              <h1 className="mt-2 text-2xl font-medium">This link will not let you in</h1>
              <p className="mt-3 text-sm leading-relaxed text-ink-2">{problem}</p>
              <Link href="/login?next=/generate" className="btn-ghost mt-6 w-full">Already have access? Sign in</Link>
            </>
          ) : (
            <>
              <div className="label">Generator invite</div>
              <h1 className="mt-2 text-2xl font-medium">Make clips on the team&apos;s account</h1>
              <p className="mt-3 text-sm leading-relaxed text-ink-2">
                You have been invited to the Viral Driven generator. Sign in with Discord, add your pictures, paste a prompt and press Generate. You get a monthly budget, and you always see the price before you send a clip.
              </p>
              <div className="mt-6"><DiscordButton next={`/join/generate/${code}/accept`} /></div>
              <p className="mt-5 font-mono text-xs leading-5 text-ink-3">
                Discord is the only way in, so the team always knows who made what. We read your Discord name, ID and avatar. Nothing else, and we never post for you.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
