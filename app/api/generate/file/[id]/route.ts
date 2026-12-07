import { NextResponse } from "next/server";
import { freshFileUrl } from "@/lib/generate/revana";
import { getGenContext } from "@/lib/generate/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Opens a finished clip's file. Used for clips made on Revana, whose file addresses stop working after a
 * short while: this asks Revana for a fresh one and sends the browser there.
 *
 * The clip is looked up as the signed-in person, so the database decides whether they may see it (their own
 * clips, or any clip for the owner). Anyone else gets "not found".
 */

// A video player asks for the same file several times in a row (once per chunk). Remember the last answer
// for a minute so each of those is not a new call to the provider.
const recent = new Map<string, { url: string; at: number }>();
const FRESH_MS = 60_000;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getGenContext();
  if (!ctx) return new NextResponse("Sign in again.", { status: 401 });

  const supabase = await createClient();
  const { data } = await supabase.from("gen_jobs").select("id, provider, provider_task_id, status, result_urls").eq("id", id).maybeSingle();
  const job = data as { provider: string; provider_task_id: string | null; status: string; result_urls: string[] | null } | null;
  if (!job || job.status !== "done") return new NextResponse("Not found", { status: 404 });

  const stored = job.result_urls?.[0] ?? null;
  let url: string | null = null;
  if (job.provider === "revana" && job.provider_task_id) {
    const hit = recent.get(id);
    if (hit && Date.now() - hit.at < FRESH_MS) {
      url = hit.url;
    } else {
      url = await freshFileUrl(job.provider_task_id);
      if (url) {
        if (recent.size > 500) recent.clear();
        recent.set(id, { url, at: Date.now() });
      }
    }
  }
  // Kie clips, and a Revana clip whose fresh address could not be fetched just now: use the address written down when it finished.
  url ??= stored;
  if (!url || !/^https:\/\//.test(url)) return new NextResponse("This file is gone.", { status: 410 });
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}
