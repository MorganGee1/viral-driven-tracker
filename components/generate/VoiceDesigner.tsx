"use client";
import { useEffect, useRef, useState } from "react";
import type { VoiceOption } from "@/lib/generate/types";

type Sample = { id: string; audio: string; seconds: number };

/**
 * "Describe a voice". The creator writes what the voice should sound like, listens to the samples
 * ElevenLabs makes up from it, names the one they like and keeps it. It joins the team's voices.
 */
export function VoiceDesigner({ onMade, onClose }: { onMade: (voice: VoiceOption) => void; onClose: () => void }) {
  const [description, setDescription] = useState("");
  const [samples, setSamples] = useState<Sample[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"samples" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  const text = description.replace(/\s+/g, " ").trim();

  async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as { samples?: Sample[]; voice?: VoiceOption; error?: string };
    return { ok: res.ok, data };
  }

  async function makeSamples() {
    if (busy || text.length < 20) return;
    setBusy("samples"); setError(null);
    try {
      const { ok, data } = await post("/api/generate/voices/design", { description: text });
      if (!ok || !data.samples?.length) { setError(data.error ?? "No samples came back. Try again."); return; }
      setSamples(data.samples);
      setChosen(null);
    } catch {
      setError("Could not reach the generator. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function keep() {
    if (busy || !chosen || name.trim().length < 2) return;
    setBusy("save"); setError(null);
    try {
      const { ok, data } = await post("/api/generate/voices", { sample: chosen, name: name.trim(), description: text });
      if (!ok || !data.voice) { setError(data.error ?? "That did not save. Try again."); return; }
      onMade(data.voice);
    } catch {
      setError("Could not reach the generator. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Describe a voice"
        className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-t-xl border border-line-2 bg-panel outline-none sm:rounded-xl">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-lg font-medium">Describe a voice</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-ink-2">Write what the voice should sound like. You get a few samples to listen to, then keep the one you like.</p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={1000} aria-label="What the voice sounds like"
              placeholder="Woman in her forties, American, warm and a little raspy. Talks fast, like she is telling a friend a secret."
              className="input w-full resize-none py-2 text-sm leading-6" />
            <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-ink-3">
              <span>Age, accent, tone and how they talk all help</span>
              <span>{description.length} / 1,000</span>
            </div>
          </div>
          <button type="button" onClick={makeSamples} disabled={!!busy || text.length < 20} className={`${samples ? "btn-ghost" : "btn-primary"} w-full disabled:cursor-not-allowed disabled:opacity-40`}>
            {busy === "samples" ? "Making samples… about 20 seconds" : samples ? "Make new samples" : "Make samples"}
          </button>

          {samples && (
            <div className="space-y-2" role="radiogroup" aria-label="Samples">
              <div className="label">Pick one</div>
              {samples.map((s, i) => (
                <div key={s.id} className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${chosen === s.id ? "border-ink bg-panel-2" : "border-line"}`}>
                  <button type="button" role="radio" aria-checked={chosen === s.id} onClick={() => setChosen(s.id)} className="shrink-0 text-left text-sm font-medium">Sample {i + 1}</button>
                  <audio controls preload="metadata" src={`data:audio/mpeg;base64,${s.audio}`} className="h-8 min-w-0 flex-1" onPlay={() => setChosen(s.id)} />
                </div>
              ))}
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Name it, like the character" aria-label="Name for the voice" className="input mt-2 w-full py-1.5" />
            </div>
          )}
          {error && <div role="status" className="rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-xs leading-relaxed text-rose">{error}</div>}
        </div>

        <div className="flex gap-2 border-t border-line px-5 py-4">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="button" onClick={keep} disabled={!!busy || !chosen || name.trim().length < 2} className="btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-40">
            {busy === "save" ? "Saving…" : !samples ? "Make samples first" : !chosen ? "Pick a sample" : name.trim().length < 2 ? "Name the voice" : `Keep as ${name.trim()}`}
          </button>
        </div>
      </div>
    </div>
  );
}
