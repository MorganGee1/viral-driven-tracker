"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RefView } from "@/lib/generate/types";

/**
 * The creator's picture library, opened from the "Add" tile.
 * Upload new pictures here, or pick ones used before, so a character sheet is uploaded once and reused forever.
 * `multi` is for reference images (pick several, numbered in the order picked). Single is for a start or end frame.
 */
export function RefPicker({
  title, library, loading, selected, multi, max, uploading, onToggle, onUpload, onArchive, onClose,
}: {
  title: string; library: RefView[]; loading: boolean; selected: string[]; multi: boolean; max: number; uploading: number;
  onToggle: (ref: RefView) => void; onUpload: (files: File[]) => void; onArchive: (ref: RefView) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // The page behind re-renders every second while a clip is rendering. Keep the latest onClose in a ref so
  // this only runs once, when the box opens: otherwise it would grab the keyboard back from the search field.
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
    return s ? library.filter((r) => r.name.toLowerCase().includes(s)) : library;
  }, [q, library]);
  const full = multi && selected.length >= max;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={`flex max-h-[88vh] w-full max-w-3xl flex-col rounded-t-xl border bg-panel outline-none sm:rounded-xl ${over ? "border-accent" : "border-line-2"}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault(); setOver(false);
          const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
          if (files.length) onUpload(files);
        }}
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-medium">{title}</h2>
            <p className="mt-0.5 text-sm text-ink-2">
              {multi ? `Pick up to ${max}. They are numbered in the order you pick them.` : "Pick one."} Pictures you upload stay here for next time.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-primary">Done</button>
        </div>

        <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
          <input ref={input} type="file" accept="image/*" multiple className="hidden"
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) onUpload(files); }} />
          <button type="button" onClick={() => input.current?.click()} className="btn-ghost">Upload pictures</button>
          <span className="font-mono text-xs text-ink-3">{uploading > 0 ? `Uploading ${uploading}…` : "or drop them anywhere on this box"}</span>
          {library.length > 12 && (
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by file name" aria-label="Search your pictures" className="input ml-auto w-52 py-1.5" />
          )}
        </div>

        <div className="min-h-40 flex-1 overflow-y-auto px-5 py-4">
          {loading && library.length === 0 ? (
            <div className="font-mono text-xs text-ink-3">Loading your pictures…</div>
          ) : shown.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-2 p-8 text-center text-sm text-ink-2">
              {library.length === 0 ? "Nothing here yet. Upload your character sheets and location plates once and they stay." : "No picture matches that search."}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
              {shown.map((r) => {
                const at = selected.indexOf(r.id);
                const on = at !== -1;
                const blocked = !on && full;
                return (
                  <div key={r.id} className="group relative">
                    <button type="button" disabled={blocked} onClick={() => onToggle(r)} aria-pressed={on}
                      className={`block w-full overflow-hidden rounded-lg border bg-bg text-left transition-colors ${on ? "border-accent" : "border-line hover:border-line-2"} ${blocked ? "cursor-not-allowed opacity-40" : ""}`}>
                      <div className="aspect-square w-full">
                        {r.url ? <img src={r.url} alt="" className="h-full w-full object-cover" /> : <div className="h-full w-full bg-panel-2" />}
                      </div>
                      <div className="truncate px-2 py-1.5 font-mono text-[11px] text-ink-2">{r.name || "Untitled"}</div>
                    </button>
                    {on && (
                      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-accent-2 px-1.5 font-mono text-[11px] leading-5 text-white">
                        {multi ? `@Image${at + 1}` : "Picked"}
                      </span>
                    )}
                    {!on && (
                      <button type="button" onClick={() => onArchive(r)} title="Take out of your library"
                        className="absolute right-1.5 top-1.5 hidden h-6 rounded bg-bg/90 px-1.5 font-mono text-[11px] text-ink-2 hover:text-rose group-hover:block group-focus-within:block">
                        Remove
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
