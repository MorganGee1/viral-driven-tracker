"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { VoiceOption } from "@/lib/generate/types";

/**
 * Picks the voice the Voice tab changes clips to. Lists the voices on the team's ElevenLabs account
 * (the team's own first) and lets the creator hear one before choosing it.
 */
export function VoicePicker({ voices, error, pickedId, onPick, onClose }: {
  /** Null while the list is loading. */
  voices: VoiceOption[] | null;
  error: string | null; pickedId: string | null;
  onPick: (voice: VoiceOption) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(pickedId);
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
    // the voice in use goes to the top
    return pickedId ? [...hit.filter((v) => v.id === pickedId), ...hit.filter((v) => v.id !== pickedId)] : hit;
  }, [q, voices, pickedId]);
  const choice = (voices ?? []).find((v) => v.id === picked) ?? null;

  function hear(v: VoiceOption) {
    const el = player.current;
    if (!el || !v.preview) return;
    if (playing === v.id) { el.pause(); setPlaying(null); return; }
    el.src = v.preview;
    el.play().then(() => setPlaying(v.id)).catch(() => setPlaying(null));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Pick a voice"
        className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-t-xl border border-line-2 bg-panel outline-none sm:rounded-xl">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-lg font-medium">Pick a voice</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-ink-2">These are the voices on the team&apos;s ElevenLabs account. Yours come first.</p>
        </div>
        <div className="px-5 pt-4">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search voices" aria-label="Search voices" className="input w-full py-1.5" />
        </div>
        <div className="min-h-40 flex-1 space-y-1.5 overflow-y-auto px-5 py-4" role="radiogroup" aria-label="Voice">
          {error && <div role="status" className="rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs leading-relaxed text-rose">{error}</div>}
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
                  {v.id === pickedId && <span className="shrink-0 font-mono text-[11px] text-ink-3">in use</span>}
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
        <div className="flex gap-2 border-t border-line px-5 py-4">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="button" disabled={!choice} onClick={() => choice && onPick(choice)} className="btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-40">
            {choice ? `Use ${choice.name}` : "Pick a voice"}
          </button>
        </div>
      </div>
    </div>
  );
}
