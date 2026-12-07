import { NextResponse } from "next/server";
import { listVoices, voiceFailure } from "@/lib/generate/eleven";
import { getGenContext } from "@/lib/generate/server";
import { voiceReady } from "@/lib/generate/voice";

export const dynamic = "force-dynamic";

/** The voices on the team's ElevenLabs account, for the "Change voice" picker. Only for people the owner has switched on. */
export async function GET() {
  const ctx = await getGenContext();
  if (!ctx) return NextResponse.json({ error: "You are signed out. Sign in again." }, { status: 401 });
  if (!ctx.budget?.can_use) return NextResponse.json({ error: "You do not have access to the generator." }, { status: 403 });
  if (!voiceReady()) return NextResponse.json({ error: "Changing voices is not switched on yet. Tell your manager." }, { status: 503 });
  try {
    return NextResponse.json({ voices: await listVoices() });
  } catch (e) {
    return NextResponse.json({ error: voiceFailure(e).replace(/ Not charged\.$/, "") }, { status: 502 });
  }
}
