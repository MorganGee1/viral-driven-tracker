import { NextResponse } from "next/server";
import { flashQuery } from "@/lib/flash";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";

/** Signed-in person lands here from an invite link: join, then go to the right place. */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const origin = new URL(request.url).origin;
  if (!/^[a-z0-9]{6,40}$/i.test(code)) return NextResponse.redirect(`${origin}/join/${encodeURIComponent(code)}`);
  if (!supabaseConfigured()) return NextResponse.redirect(`${origin}/login?setup=1`);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/join/${code}`);
  const { data, error } = await supabase.rpc("redeem_invite", { p_code: code });
  const res = data as { ok: boolean; reason?: string; role?: string; brand_id?: string | null; product_id?: string | null; already?: boolean } | null;
  if (error || !res?.ok) return NextResponse.redirect(`${origin}/join/${code}?error=${encodeURIComponent(res?.reason ?? "failed")}`);
  if (res.role === "team") {
    return NextResponse.redirect(`${origin}/app?${flashQuery("ok", res.already ? "You are already on the team." : "You are on the team. You can see every brand.")}`);
  }
  // An older link made for one product lands on that product. A brand link lands on the brand, where they pick.
  if (res.product_id) {
    return NextResponse.redirect(`${origin}/app/products/${res.product_id}${res.already ? "" : `?${flashQuery("ok", "You're in. Make a link for each place you post.")}`}`);
  }
  if (res.brand_id) {
    return NextResponse.redirect(`${origin}/app/brands/${res.brand_id}${res.already ? "" : `?${flashQuery("ok", "You're in. Pick the products you want to promote.")}`}`);
  }
  return NextResponse.redirect(`${origin}/app`);
}
