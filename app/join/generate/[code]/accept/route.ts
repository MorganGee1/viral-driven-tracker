import { NextResponse } from "next/server";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";

/** Signed-in person lands here from a generator invite link: switch them on, then open the generator. */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const origin = new URL(request.url).origin;
  if (!/^[a-z0-9]{6,40}$/i.test(code)) return NextResponse.redirect(`${origin}/join/generate/${encodeURIComponent(code)}`);
  if (!supabaseConfigured()) return NextResponse.redirect(`${origin}/login?setup=1`);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/join/generate/${code}`);
  const { data, error } = await supabase.rpc("gen_redeem_invite", { p_code: code });
  const res = data as { ok: boolean; reason?: string } | null;
  if (error || !res?.ok) return NextResponse.redirect(`${origin}/join/generate/${code}?error=${encodeURIComponent(res?.reason ?? "failed")}`);
  return NextResponse.redirect(`${origin}/generate`);
}
