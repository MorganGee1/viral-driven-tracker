import Link from "next/link";
import { redirect } from "next/navigation";
import { Studio } from "@/components/generate/Studio";
import { generatorReady, getGenContext, listJobs, missingKeys, viewsFor } from "@/lib/generate/server";
import { createClient } from "@/lib/supabase/server";

const PAGE = 24;

function Wall({ label, title, children }: { label: string; title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl p-6 pt-16">
      <div className="card p-8">
        <div className="label">{label}</div>
        <h1 className="mt-2 text-2xl font-medium">{title}</h1>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-ink-2">{children}</div>
      </div>
    </div>
  );
}

export default async function GeneratePage() {
  const ctx = await getGenContext();
  if (!ctx) redirect("/login?next=/generate");

  if (!ctx.installed || !ctx.budget) {
    return (
      <Wall label="Setup" title="The generator is not set up yet">
        {ctx.team
          ? <p>Its database tables are missing. In Supabase, open the SQL Editor, paste all of <span className="font-mono text-ink">supabase/generator.sql</span> and run it. Then reload this page.</p>
          : <p>Your manager is still setting it up. Check back soon.</p>}
      </Wall>
    );
  }

  if (!ctx.budget.can_use) {
    return (
      <Wall label="Invite only" title="You have not been switched on yet">
        <p>The generator makes video clips on the team&apos;s account, so access is by invite. Ask your manager for a generator invite link, or ask them to switch you on.</p>
        {ctx.team && (
          <p>
            You are on the team, so you can switch people on (yourself included) under{" "}
            <Link href="/generate/team" className="text-ink underline underline-offset-4">Spend and access</Link>.
          </p>
        )}
      </Wall>
    );
  }

  const supabase = await createClient();
  const rows = await listJobs(supabase, ctx.me.id, { limit: PAGE });
  const jobs = await viewsFor(supabase, rows);
  const ready = generatorReady();
  return (
    <>
      {!ready && (
        <div className="border-b border-amber/40 bg-amber/10 px-4 py-3 text-sm leading-relaxed text-amber lg:px-6">
          {ctx.team
            ? <>Generating is switched off until these are set in Vercel (Settings, Environment Variables) and the site is redeployed: <span className="font-mono">{missingKeys().join(", ")}</span>. Everything else on this page works.</>
            : <>Generating is not switched on yet. You can add your pictures and write prompts now, and send them once your manager switches it on.</>}
        </div>
      )}
      <Studio userId={ctx.me.id} ready={ready} initialJobs={jobs} initialMore={rows.length >= PAGE} initialBudget={ctx.budget} startedAt={Date.now()} />
    </>
  );
}
