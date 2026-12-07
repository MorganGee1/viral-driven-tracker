import { redirect } from "next/navigation";
import { Studio } from "@/components/generate/Studio";
import { generatorReady, getGenContext, listJobs, missingKeys, viewsFor } from "@/lib/generate/server";
import { voiceUsdPerMin } from "@/lib/generate/eleven";
import { voiceReady } from "@/lib/generate/voice";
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

  // Only the owner ever sees a "not set up" message. Everyone else who is not switched on never sees the generator.
  if (!ctx.installed || !ctx.budget) {
    if (!ctx.owner) redirect("/app");
    return (
      <Wall label="Setup" title="The generator is not set up yet">
        <p>Its database tables are missing. In Supabase, open the SQL Editor, paste all of <span className="font-mono text-ink">supabase/generator.sql</span> and run it. Then reload this page.</p>
      </Wall>
    );
  }
  if (!ctx.budget.can_use) redirect("/app");

  const supabase = await createClient();
  const rows = await listJobs(supabase, ctx.me.id, { limit: PAGE });
  const jobs = await viewsFor(supabase, rows);
  const ready = generatorReady(ctx.provider);
  return (
    <>
      {!ready && (
        <div className="border-b border-amber/40 bg-amber/10 px-4 py-3 text-sm leading-relaxed text-amber lg:px-6">
          {ctx.owner
            ? <>Generating is switched off until these are set in Vercel (Settings, Environment Variables) and the site is redeployed: <span className="font-mono">{missingKeys(ctx.provider).join(", ")}</span>. Everything else on this page works.</>
            : <>Generating is not switched on yet. You can add your pictures and write prompts now, and send them once it is switched on.</>}
        </div>
      )}
      <Studio userId={ctx.me.id} ready={ready} provider={ctx.provider} voice={{ on: voiceReady(), usdPerMin: voiceUsdPerMin() }} initialJobs={jobs} initialMore={rows.length >= PAGE} initialBudget={ctx.budget} startedAt={Date.now()} />
    </>
  );
}
