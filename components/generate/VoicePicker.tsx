"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { estimateVoiceUsd, usd } from "@/lib/generate/models";
import type { JobView, VoiceOption } from "@/lib/generate/types";

/**
 * Opened from "Change voice" on a finished clip. Lists the voices on the team's ElevenLabs account (the
 * team's own first), lets the creator hear one, and sends the clip's sound through the voice changer.
 * The voice used last time is picked already, so the same character keeps the same voice in two presses.
 */
export function VoicePicker({ job, voices, error, busy, rate, left, lastId, onPick, onClose }: {
  job: JobView;
  /** Null while the list is loading. */
  voices: VoiceOption[] | null;
  error: string | null; busy: boolean;
  /** Dollars per minute of sound, and what the creator has left this month. */
  rate: number; left: number;
  lastId: string | null;
  onPick: (voice: VoiceOption) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(lastId);
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = voices ?? [];
    const hit = s ? all.filter((v) => `${v.name} ${v.tags.join(" ")}`.toLowerCase().includes(s)) : all;
    // the voice used last time goes to the top
    return lastId ? [...hit.filter((v) => v.id === lastId), ...hit.filter((v) => v.id !== lastId)] : hit;
  }, [q, voices, lastId]);
  const choice = (voices ?? []).find((v) => v.id === picked) ?? null;
  const est = estimateVoiceUsd(job.seconds, rate);
  const tooDear = est > left + 0.00001;

  function hear(v: VoiceOption) {
    const el = player.current;
    if (!el || !v.preview) return;
    if (playing === v.id) { el.pause(); setPlaying(null); return; }
    el.src = v.preview;
    el.play().then(() => setPlaying(v.id)).catch(() => setPlaying(null));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Change the voice"
        className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-t-xl border border-line-2 bg-panel outline-none sm:rounded-xl">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-lg font-medium">Change the voice</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-ink-2">
            Same words, same timing, new voice, so the lips still match. You get the new voice as an audio file to lay under the clip.
          </p>
        </div>

        <div className="px-5 pt-4">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search voices" aria-label="Search voices" className="input w-full py-1.5" />
        </div>

        <div className="min-h-40 flex-1 space-y-1.5 overflow-y-auto px-5 py-4" role="radiogroup" aria-label="Voice">
          {voices === null && !error && <div className="font-mono text-xs text-ink-3">Loading the team&apos;s voices…</div>}
          {voices !== null && shown.length === 0 && (
            <div className="rounded-lg border border-dashed border-line-2 p-6 text-center text-sm text-ink-2">
              {voices.length === 0 ? "There are no voices on the ElevenLabs account yet." : "No voice matches that search."}
            </div>
          )}
          {shown.map((v) => (
            <div key={v.id} className={`flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${picked === v.id ? "border-ink bg-panel-2" : "border-line hover:border-line-2"}`}>
              <button type="button" role="radio" aria-checked={picked === v.id} onClick={() => setPicked(v.id)} className="min-w-0 flex-1 text-left">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{v.name}</span>
                  {v.own && <span className="pill-muted shrink-0">Yours</span>}
                  {v.id === lastId && <span className="shrink-0 font-mono text-[11px] text-ink-3">used last</span>}
                </div>
                {v.tags.length > 0 && <div className="mt-0.5 truncate font-mono text-[11px] text-ink-3">{v.tags.join(" · ")}</div>}
              </button>
              {v.preview && (
                <button type="button" onClick={() => hear(v)} className="btn-ghost btn-sm shrink-0" aria-label={`${playing === v.id ? "Stop" : "Hear"} ${v.name}`}>
                  {playing === v.id ? "Stop" : "Hear"}
                </button>
              )}
            </div>
          ))}
          <audio ref={player} onEnded={() => setPlaying(null)} className="hidden" />
        </div>

        <div className="space-y-3 border-t border-line px-5 py-4">
          {error && <div role="status" className="rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs leading-relaxed text-rose">{error}</div>}
          <div className="flex items-baseline text-sm">
            <span className="text-ink-2">{job.seconds}s of sound{choice ? ` in ${choice.name}'s voice` : ""}</span>
            <span className="leader mx-2" />
            <span className="num font-mono">about {usd(est)}</span>
          </div>
          {tooDear && <p className="text-xs leading-relaxed text-amber">You have {usd(left)} left this month. Ask your manager to raise your cap.</p>}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
            <button type="button" disabled={!choice || busy || tooDear} onClick={() => choice && onPick(choice)}
              className="btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-40">
              {busy ? "Sending…" : choice ? `Change voice to ${choice.name}` : "Pick a voice"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
