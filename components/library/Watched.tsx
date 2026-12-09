"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";

/**
 * Which videos this browser has finished. Kept in the browser only: people who get in with the password
 * share one way in, so there is no account to hang progress on. Clearing the browser's data clears it.
 */
const KEY = "vd-library-watched";
const EMPTY: ReadonlySet<string> = new Set();
let held: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function read(): ReadonlySet<string> {
  if (held) return held;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    held = new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(0, 20000) : []);
  } catch {
    held = new Set();
  }
  return held;
}
function write(next: Set<string>) {
  held = next;
  try { window.localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* private window: kept until the tab closes */ }
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  // another tab ticked something off
  const other = (e: StorageEvent) => { if (e.key === KEY) { held = null; l(); } };
  window.addEventListener("storage", other);
  return () => { listeners.delete(l); window.removeEventListener("storage", other); };
}
const useWatched = () => useSyncExternalStore(subscribe, read, () => EMPTY);

function setWatched(id: string, on: boolean) {
  const next = new Set(read());
  if (on) next.add(id); else next.delete(id);
  write(next);
}

/** The ring in front of a video in a list: filled green once it has been watched. */
export function WatchedMark({ id }: { id: string }) {
  const done = useWatched().has(id);
  return (
    <span aria-label={done ? "Watched" : "Not watched yet"} title={done ? "Watched" : "Not watched yet"}
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${done ? "border-accent bg-accent text-bg" : "border-line-2 text-transparent"}`}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
    </span>
  );
}

/** "7 of 24 watched" with a bar. Draws nothing for an empty folder. */
export function Progress({ ids, className = "" }: { ids: string[]; className?: string }) {
  const watched = useWatched();
  if (!ids.length) return null;
  const n = ids.reduce((sum, id) => sum + (watched.has(id) ? 1 : 0), 0);
  const all = n === ids.length;
  return (
    <div className={className}>
      <div className="h-1 overflow-hidden rounded bg-line-2"><div className="h-full rounded bg-accent transition-[width] duration-300" style={{ width: `${(n / ids.length) * 100}%` }} /></div>
      <div className={`num mt-1.5 text-[13px] ${all ? "text-accent" : "text-ink-3"}`}>{all ? `All ${ids.length} watched` : `${n} of ${ids.length} watched`}</div>
    </div>
  );
}

/**
 * Under the player. One press ticks the video off and moves on to the next one.
 * On the last video of a folder it just ticks it off. A watched video can be unticked.
 */
export function DoneNext({ id, nextHref }: { id: string; nextHref: string | null }) {
  const router = useRouter();
  const done = useWatched().has(id);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" onClick={() => { setWatched(id, true); if (nextHref) router.push(nextHref); }}>
        {nextHref ? "Done, next video" : done ? "Watched" : "Mark as watched"}
      </button>
      {done && <button type="button" className="text-sm text-ink-3 underline-offset-4 hover:text-ink hover:underline" onClick={() => setWatched(id, false)}>Mark as not watched</button>}
    </div>
  );
}

/** The button at the top of a folder: goes to the first video not yet watched. */
export function Continue({ ids }: { ids: string[] }) {
  const watched = useWatched();
  if (!ids.length) return null;
  const next = ids.find((id) => !watched.has(id));
  const started = ids.some((id) => watched.has(id));
  return (
    <Link href={`/library/v/${next ?? ids[0]}`} className="btn-primary">
      {!started ? "Start watching" : next ? "Continue" : "Watch again"}
    </Link>
  );
}
