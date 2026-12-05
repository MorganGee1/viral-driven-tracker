import { NextResponse } from "next/server";
import { getGenContext, listRefs } from "@/lib/generate/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The creator's own reference images, newest first. Read as the signed-in person, so only their own come back. */
export async function GET() {
  const ctx = await getGenContext();
  if (!ctx) return NextResponse.json({ error: "You are signed out. Sign in again." }, { status: 401 });
  if (!ctx.installed) return NextResponse.json({ refs: [] });
  return NextResponse.json({ refs: await listRefs(await createClient(), ctx.me.id) });
}
