import { redirect } from "next/navigation";
import { TeamView } from "@/components/generate/TeamView";
import { getGenContext } from "@/lib/generate/server";
import { loadTeam } from "@/lib/generate/team";
import { getOrigin } from "@/lib/origin";
import { createClient } from "@/lib/supabase/server";

/** Owner only: who is spending what on the generator, and who is allowed in. */
export default async function GenerateTeam({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; period?: string; q?: string }> }) {
  const sp = await searchParams;
  const ctx = await getGenContext();
  if (!ctx) redirect("/login?next=/generate/team");
  if (!ctx.owner) redirect(ctx.budget?.can_use ? "/generate" : "/app");
  if (!ctx.installed) redirect("/generate");
  const data = await loadTeam(await createClient(), sp, await getOrigin());
  return <TeamView data={data} ok={sp.ok} error={sp.error} />;
}
