import { NextResponse } from "next/server";
import { getGenContext } from "@/lib/generate/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Takes a finished clip off the creator's own feed. It is hidden, not deleted: the team still sees it and
 * what it cost still counts. Only the server may write a clip, so the server checks the clip is theirs first.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    if (!origin || !host || new URL(origin).host.toLowerCase() !== host.toLowerCase()) throw new Error("origin");
  } catch {
    return NextResponse.json({ error: "This request did not come from the generator." }, { status: 403 });
  }
  const ctx = await getGenContext();
  if (!ctx) return NextResponse.json({ error: "You are signed out. Sign in again." }, { status: 401 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: "Not switched on yet." }, { status: 503 });
  let id = "";
  try { id = String(((await request.json()) as { id?: unknown }).id ?? ""); } catch { /* handled below */ }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Which clip?" }, { status: 400 });
  const { data, error } = await createAdminClient().from("gen_jobs")
    .update({ hidden_at: new Date().toISOString() })
    .eq("id", id).eq("owner_id", ctx.me.id).in("status", ["done", "failed"]).select("id");
  if (error || !data?.length) return NextResponse.json({ error: "Could not remove that clip." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
