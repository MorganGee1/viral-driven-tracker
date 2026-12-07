"use client";
import { useState } from "react";
import { KEEP_DAYS, getModel, modelName, usd } from "@/lib/generate/models";
import type { JobView } from "@/lib/generate/types";

const SHAPE: Record<string, string> = {
  "9:16": "aspect-[9/16]", "16:9": "aspect-video", "1:1": "aspect-square", "3:4": "aspect-[3/4]", "4:3": "aspect-[4/3]", "21:9": "aspect-[21/9]",
};

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The provider deletes a finished file after KEEP_DAYS days. This is the last day it can be downloaded. */
function keepUntil(finishedAt: string | null, now: number): { label: string; gone: boolean } | null {
  if (!finishedAt) return null;
  const end = Date.parse(finishedAt) + KEEP_DAYS * 86400000;
  return {
    // said in UTC so the server and the browser always write the same day
    label: new Date(end).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
    gone: now > end,
  };
}

async function save(url: string, name: string) {
  // Try to save the file straight to the computer. If the file's host will not allow that, open it instead.
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("fetch");
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

/**
 * One clip in the feed: the video (or where it is in the queue, or why it failed), what made it, what it cost.
 * `now` is the time to count from. It is handed in (never read from the clock in here) so the page the server
 * builds and the page the browser builds are the same.
 */
export function JobCard({ job, now, onReuse, onHide, onVoice, owner }: {
  job: JobView; now: number; onReuse?: (job: JobView) => void; onHide?: (job: JobView) => void;
  /** Opens the voice picker for this clip. Left out when changing voices is not switched on. */
  onVoice?: (job: JobView) => void; owner?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const spec = getModel(job.model);
  const shape = job.mode === "frames" ? "aspect-[9/16]" : SHAPE[job.settings?.aspect] ?? "aspect-[9/16]";
  const waiting = job.status === "queued" || job.status === "running";
  // Kie says how long it keeps a file. Revana does not, so its clips carry no last day.
  const keep = job.provider === "revana" ? null : keepUntil(job.finished_at, now);
  const long = job.prompt.length > 180;
  // the clip and its new voices download under the same name, so they sit together in the editor's folder
  const fileBase = `${modelName(job.model).replace(/\W+/g, "-").toLowerCase()}-${job.id.slice(0, 8)}`;
  const canVoice = !!onVoice && job.status === "done" && !!job.url && !keep?.gone && job.settings?.audio !== false;

  async function copy() {
    try { await navigator.clipboard.writeText(job.prompt); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  }

  return (
    <article className="card overflow-hidden">
      <div className={`relative w-full bg-black ${shape} max-h-[70vh]`}>
        {job.status === "done" && job.url && !keep?.gone && (
          <video src={`${job.url}#t=0.1`} controls playsInline loop preload="metadata" className="absolute inset-0 h-full w-full object-contain" />
        )}
        {job.status === "done" && (!job.url || keep?.gone) && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-ink-3">
            This file was kept for {KEEP_DAYS} days and is gone now. Reuse the prompt to make it again.
          </div>
        )}
        {waiting && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-panel-2 p-6 text-center">
            <div className="h-1 w-24 overflow-hidden rounded bg-line-2"><div className="gen-run h-full w-1/3 rounded bg-ink-2" /></div>
            <div className="text-sm font-medium">{job.status === "queued" ? "Sending" : "Rendering"}</div>
            <div className="font-mono text-xs text-ink-3">{clock(now - Date.parse(job.started_at ?? job.created_at))}{spec ? ` · usually ${spec.typical}` : ""}</div>
            <div className="font-mono text-[11px] text-ink-3">You can close this page. It will be here when you come back.</div>
          </div>
        )}
        {job.status === "failed" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-panel-2 p-6 text-center">
            <div className="text-sm font-medium text-rose">Did not render</div>
            <div className="max-w-xs text-sm leading-relaxed text-ink-2">{job.error ?? "The model failed on this clip. Not charged."}</div>
          </div>
        )}
      </div>

      <div className="space-y-3 p-3">
        <div className="flex items-baseline gap-2">
          <span className="pill-muted shrink-0">{modelName(job.model)}</span>
          <span className="num min-w-0 truncate font-mono text-xs text-ink-3">
            {[`${job.seconds}s`, job.settings?.resolution, job.mode === "frames" ? "from a frame" : job.settings?.aspect, job.settings?.audio === false ? "no sound" : null].filter(Boolean).join(" · ")}
          </span>
          <span className="num ml-auto shrink-0 font-mono text-xs text-ink-2" title={job.final ? "What this clip was charged" : "Estimate until the clip finishes"}>
            {job.status === "failed" ? "$0.00" : `${job.final ? "" : "~"}${usd(job.usd)}`}
          </span>
        </div>

        {owner && <div className="font-mono text-xs text-ink-3">{owner}</div>}

        <div>
          <p className={`whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-2 ${open || !long ? "" : "line-clamp-3"}`}>{job.prompt}</p>
          {long && <button type="button" onClick={() => setOpen(!open)} className="mt-1 font-mono text-xs text-ink-3 underline underline-offset-4 hover:text-ink">{open ? "Show less" : "Show the whole prompt"}</button>}
        </div>

        {job.refs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {job.refs.map((r, i) => (
              <div key={`${r.id}-${i}`} className="relative h-10 w-10 overflow-hidden rounded border border-line bg-bg" title={r.role === "ref" ? `@Image${i + 1}` : r.role === "first" ? "Start frame" : "End frame"}>
                {r.url ? <img src={r.url} alt="" className="h-full w-full object-cover" /> : null}
              </div>
            ))}
          </div>
        )}

        {job.voices.length > 0 && (
          <div className="space-y-2.5 rounded-lg border border-line p-2.5">
            <div className="label">New voice</div>
            {job.voices.map((v) => (
              <div key={v.id} className="space-y-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 truncate text-sm font-medium">{v.voice}</span>
                  <span className="num ml-auto shrink-0 font-mono text-xs text-ink-2">{v.status === "failed" ? "$0.00" : usd(v.usd)}</span>
                </div>
                {v.status === "done" && v.url ? (
                  <div className="flex items-center gap-2">
                    <audio controls preload="none" src={v.url} className="h-8 min-w-0 flex-1" />
                    <button type="button" className="btn-ghost btn-sm shrink-0"
                      onClick={() => save(v.url as string, `${fileBase}-${v.voice.replace(/\W+/g, "-").toLowerCase()}.mp3`)}>
                      Audio
                    </button>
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
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {job.status === "done" && job.url && !keep?.gone && (
            <button type="button" disabled={saving} className="btn-primary btn-sm"
              onClick={async () => { setSaving(true); await save(job.url as string, `${fileBase}.mp4`); setSaving(false); }}>
              {saving ? "Saving…" : "Download"}
            </button>
          )}
          {canVoice && <button type="button" onClick={() => onVoice?.(job)} className="btn-ghost btn-sm">Change voice</button>}
          {onReuse && <button type="button" onClick={() => onReuse(job)} className="btn-ghost btn-sm">Reuse</button>}
          <button type="button" onClick={copy} className="btn-ghost btn-sm">{copied ? "Copied" : "Copy prompt"}</button>
          {onHide && !waiting && <button type="button" onClick={() => onHide(job)} className="ml-auto font-mono text-xs text-ink-3 hover:text-rose">Remove</button>}
        </div>
        {job.status === "done" && keep && !keep.gone && (
          <div className="font-mono text-[11px] text-ink-3">Download by {keep.label}. Files are kept {KEEP_DAYS} days.</div>
        )}
        {job.status === "done" && job.url && job.provider === "revana" && (
          <div className="font-mono text-[11px] text-ink-3">Download it today. Files are only kept for a limited time.</div>
        )}
      </div>
    </article>
  );
}
