import { redirect } from "next/navigation";
import { VoiceStudio } from "@/components/generate/VoiceStudio";
import { voiceUsdPerMin } from "@/lib/generate/eleven";
import { KEEP_DAYS } from "@/lib/generate/models";
import { getGenContext, listJobs, viewsFor } from "@/lib/generate/server";
import { voiceReady } from "@/lib/generate/voice";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Voice" };

/** The Voice tab: the signed-in creator's finished clips, each ready to have its voice changed. */
export default async function VoicePage() {
  const ctx = await getGenContext();
  if (!ctx) redirect("/login?next=/generate/voice");
  if (!ctx.installed || !ctx.budget) redirect("/generate");
  if (!ctx.budget.can_use) redirect("/app");
  if (!voiceReady()) {
    return (
      <div className="mx-auto max-w-xl p-6 pt-16">
        <div className="card p-8">
          <div className="label">Voice</div>
          <h1 className="mt-2 text-2xl font-medium">Changing voices is not switched on yet</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            {ctx.owner
              ? <>Add <span className="font-mono text-ink">ELEVENLABS_API_KEY</span> in Vercel (Settings, Environment Variables), then redeploy.</>
              : "Ask your manager to switch it on."}
          </p>
        </div>
      </div>
    );
  }
  const supabase = await createClient();
  const now = Date.now();
  // finished, made with sound, and the file is still there (Kie deletes a clip's file after KEEP_DAYS days)
  const rows = (await listJobs(supabase, ctx.me.id, { limit: 60 })).filter((j) =>
    j.status === "done" && j.settings?.audio !== false
    && (j.provider === "revana" || !j.finished_at || now < Date.parse(j.finished_at) + KEEP_DAYS * 86400000));
  const jobs = (await viewsFor(supabase, rows)).filter((j) => j.url);
  return <VoiceStudio initialJobs={jobs} initialBudget={ctx.budget} usdPerMin={voiceUsdPerMin()} startedAt={now} />;
}
