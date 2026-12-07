import { NextResponse } from "next/server";
import { designVoice, saveVoiceFailure } from "@/lib/generate/eleven";
import { getGenContext } from "@/lib/generate/server";
import { voiceReady } from "@/lib/generate/voice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bad = (status: number, error: string) => NextResponse.json({ error }, { status });

/**
 * "Describe a voice": the creator writes what the voice should sound like and gets a few samples back to
 * listen to. Nothing is saved on the ElevenLabs account here. Keeping one is a second step (the voices route).
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    if (!origin || !host || new URL(origin).host.toLowerCase() !== host.toLowerCase()) throw new Error("origin");
  } catch {
    return bad(403, "This request did not come from the generator.");
  }
  const ctx = await getGenContext();
  if (!ctx) return bad(401, "You are signed out. Sign in again.");
  if (!ctx.budget?.can_use) return bad(403, "You do not have access to the generator.");
  if (!voiceReady()) return bad(503, "Changing voices is not switched on yet. Tell your manager.");

  let body: Record<string, unknown>;
  try { body = (await request.json()) as Record<string, unknown>; } catch { return bad(400, "That request could not be read."); }
  const description = String(body.description ?? "").replace(/\s+/g, " ").trim();
  if (description.length < 20) return bad(400, "Say a bit more. Age, accent, tone and how they talk all help.");
  if (description.length > 1000) return bad(400, "That is too long. Keep it under 1,000 characters.");
  try {
    return NextResponse.json({ samples: await designVoice(description) });
  } catch (e) {
    return bad(502, saveVoiceFailure(e));
  }
}
