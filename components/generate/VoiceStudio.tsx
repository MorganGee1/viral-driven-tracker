"use client";
import { useCallback, useEffect, useState } from "react";
import { SHAPE, clock, save } from "@/components/generate/JobCard";
import { VoiceDesigner } from "@/components/generate/VoiceDesigner";
import { VoicePicker } from "@/components/generate/VoicePicker";
import { estimateVoiceUsd, modelName, usd } from "@/lib/generate/models";
import type { Budget, JobView, VoiceOption, VoiceTrack } from "@/lib/generate/types";

const VOICE_KEY = "vd-generate-voice-v1";
const open = (s: string) => s === "queued" || s === "running";

/**
 * The Voice tab. Everything about changing a clip's voice lives here and nowhere else.
 * Pick the voice once at the top, then press the button on each clip that should have it. Each clip's new
 * voice comes back as an audio file on its card: same words, same timing, so it lays under the video with
 * the lips still matching.
 */
export function VoiceStudio({ initialJobs, initialBudget, usdPerMin, startedAt }: {
  /** The creator's finished clips that have sound and whose file is still there, newest first. */
  initialJobs: JobView[]; initialBudget: Budget;
  /** Dollars per minute of sound. */
  usdPerMin: number;
  startedAt: number;
}) {
  const [jobs, setJobs] = useState<JobView[]>(initialJobs);
  const [budget, setBudget] = useState<Budget>(initialBudget);
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  const [voiceId, setVoiceId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [describing, setDescribing] = useState(false);
  const [sending, setSending] = useState<string[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  // saving a clip's own voice: which clip's form is open, the name typed, and how it went
  const [naming, setNaming] = useState<{ id: string; name: string; busy: boolean; error: string | null } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [now, setNow] = useState(startedAt);

  const voice = (voices ?? []).find((v) => v.id === voiceId) ?? null;
  const waiting = jobs.filter((j) => j.voices.some((v) => open(v.status))).map((j) => j.id);
  const anyOpen = waiting.length > 0;

  // the team's voices, and the one used last time
  useEffect(() => {
    let dead = false;
    try { setVoiceId(window.localStorage.getItem(VOICE_KEY)); } catch { /* storage blocked: fine */ }
    (async () => {
      try {
        const res = await fetch("/api/generate/voices", { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as { voices?: VoiceOption[]; error?: string };
        if (dead) return;
        if (res.ok && data.voices) setVoices(data.voices);
        else setVoicesError(data.error ?? "Could not load the voices. Reload the page.");
      } catch {
        if (!dead) setVoicesError("Could not reach the generator. Check your connection and reload.");
      }
    })();
    return () => { dead = true; };
  }, []);

  // keep the cards fresh while a voice is being made
  const waitingKey = waiting.join(",");
  const refresh = useCallback(async () => {
    if (!waitingKey) return;
    try {
      const res = await fetch(`/api/generate/voice?clips=${waitingKey}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { voices: Record<string, VoiceTrack[]>; budget: Budget | null };
      if (data.budget) setBudget({ ...data.budget, used: Number(data.budget.used), left: Number(data.budget.left), cap: data.budget.cap === null ? null : Number(data.budget.cap) });
      setJobs((old) => old.map((j) => {
        const fresh = data.voices[j.id];
        if (!fresh) return j;
        // a finished audio file keeps the address it already has, or the player would restart on every check
        return { ...j, voices: fresh.map((v) => { const was = j.voices.find((o) => o.id === v.id); return was?.url && v.url ? { ...v, url: was.url } : v; }) };
      }));
    } catch { /* offline for a moment: the next tick tries again */ }
  }, [waitingKey]);

  useEffect(() => { setNow(Date.now()); }, []);
  useEffect(() => {
    if (!anyOpen) return;
    const poll = setInterval(refresh, 3000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [anyOpen, refresh]);

  function pick(v: VoiceOption) {
    setVoiceId(v.id);
    try { window.localStorage.setItem(VOICE_KEY, v.id); } catch { /* storage blocked: fine */ }
    setPicking(false);
  }

  // "Save this voice": the voice in this clip becomes one of the team's voices, and the one in use
  async function saveVoice() {
    const form = naming;
    if (!form || form.busy || form.name.trim().length < 2) return;
    setNaming({ ...form, busy: true, error: null });
    try {
      const res = await fetch("/api/generate/voices", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: form.id, name: form.name.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { voice?: VoiceOption; error?: string };
      if (!res.ok || !data.voice) {
        setNaming({ ...form, busy: false, error: data.error ?? "That did not save. Try again." });
        return;
      }
      const made = data.voice;
      setVoices((old) => [made, ...(old ?? []).filter((v) => v.id !== made.id)]);
      pick(made);
      setSaved(made.name);
      setNaming(null);
    } catch {
      setNaming({ ...form, busy: false, error: "Could not reach the generator. Check your connection and try again." });
    }
  }

  async function change(job: JobView) {
    if (!voice || sending.includes(job.id)) return;
    setSending((s) => [...s, job.id]);
    setProblems((p) => ({ ...p, [job.id]: "" }));
    try {
      const res = await fetch("/api/generate/voice", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: job.id, voiceId: voice.id }),
      });
      const data = (await res.json().catch(() => ({}))) as { track?: VoiceTrack; budget?: Budget | null; error?: string };
      if (!res.ok || !data.track) {
        setProblems((p) => ({ ...p, [job.id]: data.error ?? "That did not send. Try again." }));
      } else {
        const track = data.track;
        if (data.budget) setBudget({ ...data.budget, used: Number(data.budget.used), left: Number(data.budget.left), cap: data.budget.cap === null ? null : Number(data.budget.cap) });
        setJobs((old) => old.map((j) => (j.id === job.id ? { ...j, voices: [...j.voices.filter((t) => t.id !== track.id), track] } : j)));
        setNow(Date.now());
      }
    } catch {
      setProblems((p) => ({ ...p, [job.id]: "Could not reach the generator. Check your connection and try again." }));
    } finally {
      setSending((s) => s.filter((id) => id !== job.id));
    }
  }

  return (
    <div className="mx-auto max-w-[1680px] p-4 lg:p-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-medium">Change a clip&apos;s voice</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-2">
            Pick the voice once, then press the button on each clip. You get the same words and timing in the new voice as an audio file, so it lays under the clip with the lips still matching.
            Found a clip where the character sounds right? Press &quot;Save this voice&quot; on it to keep that voice for every other clip.
          </p>
        </div>
        <div className="font-mono text-xs text-ink-3">Left this month <span className="num text-ink-2">{usd(budget.left)}</span></div>
      </div>

      <div className="card mt-4 flex flex-wrap items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <div className="label">Voice</div>
          <div className="mt-0.5 truncate text-sm font-medium">
            {voice ? voice.name : voices === null && !voicesError ? "Loading…" : "None picked yet"}
            {voice && voice.tags.length > 0 && <span className="ml-2 font-mono text-[11px] font-normal text-ink-3">{voice.tags.join(" · ")}</span>}
          </div>
          {voicesError && <div className="mt-1 text-xs leading-relaxed text-rose">{voicesError}</div>}
        </div>
        <button type="button" onClick={() => { setSaved(null); setDescribing(true); }} className="btn-ghost">Describe a voice</button>
        <button type="button" onClick={() => setPicking(true)} className={voice ? "btn-ghost" : "btn-primary"}>{voice ? "Change voice" : "Pick a voice"}</button>
      </div>
      {saved && (
        <div role="status" className="mt-3 rounded-lg border border-sky/40 bg-sky/10 px-3 py-2 text-xs leading-relaxed text-sky">
          Saved &quot;{saved}&quot; to the team&apos;s voices. It is the voice in use now, so the buttons below change clips to it.
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="card mt-4 flex min-h-[40vh] flex-col items-center justify-center p-10 text-center">
          <div className="text-lg font-medium">No clips to work on yet</div>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-2">Finished clips that have sound show up here. Make one on the Create tab first.</p>
        </div>
      ) : (
        <div className="mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {jobs.map((job) => {
            const est = estimateVoiceUsd(job.seconds, usdPerMin);
            const fileBase = `${modelName(job.model).replace(/\W+/g, "-").toLowerCase()}-${job.id.slice(0, 8)}`;
            const busy = sending.includes(job.id);
            const tooDear = est > budget.left + 0.00001;
            const shape = job.mode === "frames" ? "aspect-[9/16]" : SHAPE[job.settings?.aspect] ?? "aspect-[9/16]";
            return (
              <article key={job.id} className="card overflow-hidden">
                <div className={`relative w-full bg-black ${shape} max-h-[36vh]`}>
                  {job.url && <video src={`${job.url}#t=0.1`} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full object-contain" />}
                </div>
                <div className="space-y-3 p-3">
                  <div className="flex items-baseline gap-2">
                    <span className="pill-muted shrink-0">{modelName(job.model)}</span>
                    <span className="num min-w-0 truncate font-mono text-xs text-ink-3">{job.seconds}s</span>
                    <button type="button" onClick={() => save(job.url as string, `${fileBase}.mp4`)} className="ml-auto shrink-0 font-mono text-xs text-ink-3 underline underline-offset-4 hover:text-ink">Video</button>
                  </div>
                  <p className="line-clamp-2 break-words text-xs leading-relaxed text-ink-3">{job.prompt}</p>

                  {job.voices.map((v) => (
                    <div key={v.id} className="space-y-1.5 rounded-lg border border-line p-2.5">
                      <div className="flex items-baseline gap-2">
                        <span className="min-w-0 truncate text-sm font-medium">{v.voice}</span>
                        <span className="num ml-auto shrink-0 font-mono text-xs text-ink-2">{v.status === "failed" ? "$0.00" : usd(v.usd)}</span>
                      </div>
                      {v.status === "done" && v.url ? (
                        <div className="flex items-center gap-2">
                          <audio controls preload="none" src={v.url} className="h-8 min-w-0 flex-1" />
                          <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => save(v.url as string, `${fileBase}-${v.voice.replace(/\W+/g, "-").toLowerCase()}.mp3`)}>Audio</button>
                        </div>
                      ) : v.status === "failed" ? (
                        <div className="text-xs leading-relaxed text-rose">{v.error ?? "The voice could not be changed. Not charged."}</div>
                      ) : v.status === "done" ? (
                        <div className="font-mono text-xs text-ink-3">This audio file is gone. Change the voice again to remake it.</div>
                      ) : (
                        <div className="font-mono text-xs text-ink-3">Changing the voice… {clock(now - Date.parse(v.started_at ?? v.created_at))} · usually under a minute</div>
                      )}
                    </div>
                  ))}

                  {problems[job.id] && <div role="status" className="text-xs leading-relaxed text-rose">{problems[job.id]}</div>}
                  <button type="button" disabled={!voice || busy || tooDear} onClick={() => change(job)}
                    className="btn-ghost w-full disabled:cursor-not-allowed disabled:opacity-40"
                    title={tooDear ? `You have ${usd(budget.left)} left this month` : undefined}>
                    {busy ? "Sending…" : !voice ? "Pick a voice first" : tooDear ? "Over your cap" : `Change to ${voice.name} · ${usd(est)}`}
                  </button>

                  {naming?.id === job.id ? (
                    <form className="space-y-2 rounded-lg border border-line p-2.5" onSubmit={(e) => { e.preventDefault(); saveVoice(); }}>
                      <div className="text-xs leading-relaxed text-ink-2">Keeps the voice in this clip as one of the team&apos;s voices. Name it after the character.</div>
                      <input autoFocus value={naming.name} maxLength={40} placeholder="Dani" aria-label="Name for the voice"
                        onChange={(e) => setNaming({ ...naming, name: e.target.value, error: null })} className="input w-full py-1.5" />
                      {naming.error && <div role="status" className="text-xs leading-relaxed text-rose">{naming.error}</div>}
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setNaming(null)} className="btn-ghost btn-sm">Cancel</button>
                        <button type="submit" disabled={naming.busy || naming.name.trim().length < 2} className="btn-primary btn-sm flex-1 disabled:cursor-not-allowed disabled:opacity-40">
                          {naming.busy ? "Saving…" : "Save voice"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" onClick={() => { setSaved(null); setNaming({ id: job.id, name: "", busy: false, error: null }); }}
                      className="w-full text-center font-mono text-xs text-ink-3 underline underline-offset-4 hover:text-ink">
                      Save this voice
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {describing && (
        <VoiceDesigner onClose={() => setDescribing(false)} onMade={(made) => {
          setVoices((old) => [made, ...(old ?? []).filter((v) => v.id !== made.id)]);
          pick(made);
          setSaved(made.name);
          setDescribing(false);
        }} />
      )}
      {picking && <VoicePicker voices={voices} error={voicesError} pickedId={voiceId} onPick={pick} onClose={() => setPicking(false)} />}
    </div>
  );
}
