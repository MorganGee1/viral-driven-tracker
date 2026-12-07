import { NextResponse } from "next/server";
import { JOB_COLS, canSettle, getGenContext, listJobs, settleStale, viewsFor, type JobRow } from "@/lib/generate/server";
import { VOICE_MODEL } from "@/lib/generate/models";
import { closeDeadVoices } from "@/lib/generate/voice";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PAGE = 24;

/**
 * The creator's own clips, newest first, plus what they have left to spend.
 * The screen asks for this every few seconds while a clip is rendering. `?before=` loads an older page.
 * Reading is done as the signed-in person, so the database decides what they may see (their own, nothing else).
 */
export async function GET(request: Request) {
  const ctx = await getGenContext();
  if (!ctx) return NextResponse.json({ error: "You are signed out. Sign in again." }, { status: 401 });
  if (!ctx.installed) return NextResponse.json({ jobs: [], budget: null, more: false });
  const before = new URL(request.url).searchParams.get("before");
  const older = before && !isNaN(Date.parse(before)) ? before : null;
  const supabase = await createClient();

  // `full` says whether the page came back full, which is how the screen knows there are older clips to load
  const load = async (): Promise<{ rows: JobRow[]; full: boolean }> => {
    const page = await listJobs(supabase, ctx.me.id, { before: older, limit: PAGE });
    if (older) return { rows: page, full: page.length >= PAGE };
    // always include clips still rendering, even ones that have slid off the first page
    const { data } = await supabase.from("gen_jobs").select(JOB_COLS)
      .eq("owner_id", ctx.me.id).is("hidden_at", null).neq("model", VOICE_MODEL).in("status", ["queued", "running"]).limit(40);
    const open = (data ?? []) as unknown as JobRow[];
    const seen = new Set(page.map((j) => j.id));
    return { rows: [...page, ...open.filter((j) => !seen.has(j.id))], full: page.length >= PAGE };
  };

  if (!older && canSettle()) await closeDeadVoices(createAdminClient(), ctx.me.id);
  let got = await load();
  if (!older && canSettle() && (await settleStale(createAdminClient(), got.rows))) got = await load();
  const { data: budget } = await supabase.rpc("gen_my_budget");
  return NextResponse.json({ jobs: await viewsFor(supabase, got.rows), budget, more: got.full });
}
