import { NextResponse } from "next/server";
import { callbackSigned } from "@/lib/generate/kie";
import { canSettle, settle } from "@/lib/generate/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The provider calls this when a clip finishes or fails.
 *
 * Nothing in the call is believed. It is only a nudge: the task id is looked up among clips we sent, and the
 * provider is then asked directly for that clip's state and charge. So a made-up call can do nothing except
 * make us check a clip a little early. With KIE_WEBHOOK_KEY set, calls without the provider's signature are
 * turned away before that.
 */
export async function POST(request: Request) {
  let taskId = "";
  try {
    const body = (await request.json()) as { data?: { taskId?: unknown; task_id?: unknown } };
    taskId = String(body?.data?.taskId ?? body?.data?.task_id ?? "");
  } catch { /* handled below */ }
  if (!/^[\w.-]{6,100}$/.test(taskId)) return NextResponse.json({ code: 400, msg: "no task id" }, { status: 400 });
  if (!callbackSigned(taskId, request.headers.get("x-webhook-timestamp"), request.headers.get("x-webhook-signature"))) {
    return NextResponse.json({ code: 401, msg: "bad signature" }, { status: 401 });
  }
  if (canSettle()) {
    const admin = createAdminClient();
    const { data } = await admin.from("gen_jobs").select("id, provider, provider_task_id, est_usd, status, started_at").eq("provider_task_id", taskId).maybeSingle();
    if (data && data.status === "running") await settle(admin, data);
  }
  return NextResponse.json({ code: 200, msg: "success" });
}
