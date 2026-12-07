import { NextResponse } from "next/server";
import { addVoice, keepDesignedVoice, listVoices, saveVoiceFailure, voiceFailure } from "@/lib/generate/eleven";
import { getGenContext } from "@/lib/generate/server";
import { Plain, clipForVoice, clipSound, voiceReady } from "@/lib/generate/voice";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

const bad = (status: number, error: string) => NextResponse.json({ error }, { status });

/**
 * Adds a voice to the team's ElevenLabs account, one of two ways.
 * "Save this voice" makes it from one of the creator's own finished clips, so a character whose voice came
 * out right can be given that same voice in every other clip. Only clips made here can be used, never a
 * file from outside, so nobody's real voice can be put in.
 * "Describe a voice" keeps one of the samples ElevenLabs made up from a written description.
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
  const clipId = String(body.job ?? "");
  const name = String(body.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (name.length < 2) return bad(400, "Give the voice a name.");

  // a voice made up from a description (see the design route): keep the sample the creator chose
  if (body.sample) {
    const sampleId = String(body.sample);
    const description = String(body.description ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(sampleId)) return bad(400, "Pick one of the samples.");
    if (description.length < 20) return bad(400, "Describe the voice in a sentence or two.");
    try {
      const id = await keepDesignedVoice(name, description, sampleId);
      return NextResponse.json({ voice: { id, name, tags: [], preview: null, own: true } });
    } catch (e) {
      return bad(502, saveVoiceFailure(e));
    }
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clipId)) return bad(400, "Which clip?");

  const found = await clipForVoice(createAdminClient(), ctx.me.id, clipId);
  if ("error" in found) return bad(found.status, found.error);
  try {
    const sound = await clipSound(found.clip);
    // who saved it and from what, written on the voice itself so it can be traced from the ElevenLabs side
    const note = `Saved in Viral Driven Generate by ${ctx.me.username} from clip ${clipId.slice(0, 8)}.`;
    const id = await addVoice(name, note, sound.bytes, sound.name, sound.type);
    return NextResponse.json({ voice: { id, name, tags: [], preview: null, own: true } });
  } catch (e) {
    return bad(e instanceof Plain ? 400 : 502, e instanceof Plain ? e.message.replace(/ Not charged\.$/, "") : saveVoiceFailure(e));
  }
}
