"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { JobCard } from "@/components/generate/JobCard";
import { PromptBox, type PromptHandle } from "@/components/generate/PromptBox";
import { RefPicker } from "@/components/generate/RefPicker";
import { VoicePicker } from "@/components/generate/VoicePicker";
import { addToLibrary, archiveFromLibrary } from "@/lib/generate/image";
import {
  MAX_BATCH, MODELS, clampDuration, estimateUsd, getModel, imageMentions, promptSpec, ratePerSec, rateRange, refProblem, usd, usdRate,
  type Aspect, type ModelKey, type Provider, type Resolution, type Settings,
} from "@/lib/generate/models";
import type { Budget, JobView, RefView, VoiceOption, VoiceTrack } from "@/lib/generate/types";
import { createClient } from "@/lib/supabase/client";

type Tab = "refs" | "frames";
type Target = "refs" | "first" | "last";
type Draft = {
  model: ModelKey; tab: Tab; prompt: string; settings: Settings; count: number;
  refs: string[]; first: string | null; last: string | null;
};
const DRAFT_KEY = "vd-generate-draft-v1";
const VOICE_KEY = "vd-generate-voice-v1";

function readBudget(raw: unknown): Budget | null {
  const b = raw as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return null;
  return {
    can_use: !!b.can_use, used: Number(b.used ?? 0), cap: b.cap === null || b.cap === undefined ? null : Number(b.cap),
    left: Number(b.left ?? 0), limited_by: b.limited_by === "team" ? "team" : "cap", max_running: Number(b.max_running ?? 4),
  };
}

/** A small rectangle in the shape of the clip, so 9:16 and 16:9 cannot be mixed up at a glance. */
function ShapeGlyph({ aspect }: { aspect: Aspect }) {
  const [w, h] = aspect.split(":").map(Number);
  const k = 14 / Math.max(w, h);
  return <span aria-hidden className="inline-block rounded-[2px] border border-current" style={{ width: Math.max(5, w * k), height: Math.max(5, h * k) }} />;
}

/**
 * The generator screen. Left: what to make (model, pictures, prompt, settings, price). Right: what was made.
 * `ready` is false until the provider key is on the site. `userId` is who is signed in (pictures are filed under it).
 * `provider` is who renders the clips right now: the prices on screen are that provider's.
 */
export function Studio({ userId, ready, provider, voice, initialJobs, initialMore, initialBudget, startedAt }: {
  userId: string; ready: boolean; provider: Provider; initialJobs: JobView[]; initialMore: boolean; initialBudget: Budget;
  /** Changing a finished clip's voice: whether it is switched on, and what a minute of sound costs. */
  voice: { on: boolean; usdPerMin: number };
  /** The server's clock when it built the page, so timers start from the same number on both sides. */
  startedAt: number;
}) {
  const supabase = useMemo(() => createClient(), []);
  const promptRef = useRef<PromptHandle>(null);

  // ---- what to make ----
  const [model, setModel] = useState<ModelKey>("seedance-2-5");
  const [pickingModel, setPickingModel] = useState(false);
  const [tab, setTab] = useState<Tab>("refs");
  const [refs, setRefs] = useState<RefView[]>([]);
  const [first, setFirst] = useState<RefView | null>(null);
  const [last, setLast] = useState<RefView | null>(null);
  const [prompt, setPrompt] = useState("");
  const [settings, setSettings] = useState<Settings>({ duration: 12, resolution: "720p", aspect: "9:16", audio: true });
  const [count, setCount] = useState(1);

  // ---- pictures ----
  const [library, setLibrary] = useState<RefView[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [picker, setPicker] = useState<Target | null>(null);
  const [uploading, setUploading] = useState(0);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropping, setDropping] = useState(false);

  // ---- what was made ----
  const [jobs, setJobs] = useState<JobView[]>(initialJobs);
  const [more, setMore] = useState(initialMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [budget, setBudget] = useState<Budget>(initialBudget);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ bad: boolean; text: string } | null>(null);
  const [now, setNow] = useState(startedAt);

  // ---- changing a clip's voice ----
  const [voiceFor, setVoiceFor] = useState<JobView | null>(null);
  const [voiceList, setVoiceList] = useState<VoiceOption[] | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [lastVoice, setLastVoice] = useState<string | null>(null);
  useEffect(() => { try { setLastVoice(window.localStorage.getItem(VOICE_KEY)); } catch { /* storage blocked: fine */ } }, []);

  const spec = getModel(model) ?? MODELS[0];
  const mode = tab === "frames" ? "frames" : refs.length ? "reference" : "text";
  const open = (s: string) => s === "queued" || s === "running";
  const anyOpen = jobs.some((j) => open(j.status) || j.voices.some((v) => open(v.status)));

  // ---- load the library, then put back whatever was on screen last time ----
  useEffect(() => {
    let dead = false;
    (async () => {
      let lib: RefView[] = [];
      try {
        const res = await fetch("/api/generate/refs", { cache: "no-store" });
        if (res.ok) lib = ((await res.json()) as { refs: RefView[] }).refs ?? [];
      } catch { /* an empty library still lets them upload */ }
      if (dead) return;
      setLibrary(lib);
      setLibraryLoading(false);
      try {
        const d = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
        const s = d && getModel(d.model);
        if (!d || !s) return;
        const byId = new Map(lib.map((r) => [r.id, r]));
        setModel(s.key);
        setTab(d.tab === "frames" ? "frames" : "refs");
        setPrompt(String(d.prompt ?? "").slice(0, s.promptMax));
        setSettings({
          duration: clampDuration(s, Number(d.settings?.duration)),
          resolution: ratePerSec(s, d.settings?.resolution) !== null ? d.settings.resolution : s.defaultResolution,
          aspect: s.aspects.includes(d.settings?.aspect) ? d.settings.aspect : s.aspects[0],
          audio: d.settings?.audio !== false,
        });
        setCount(Math.min(MAX_BATCH, Math.max(1, Number(d.count) || 1)));
        setRefs((d.refs ?? []).map((id) => byId.get(id)).filter((r): r is RefView => !!r).slice(0, s.maxRefs));
        setFirst((d.first && byId.get(d.first)) || null);
        setLast((d.last && byId.get(d.last)) || null);
      } catch { /* nothing saved, or this browser blocks storage: start blank */ }
    })();
    return () => { dead = true; };
  }, []);

  // remember what is on screen, so a refresh or a closed tab loses nothing
  useEffect(() => {
    if (libraryLoading) return;
    const d: Draft = { model, tab, prompt, settings, count, refs: refs.map((r) => r.id), first: first?.id ?? null, last: last?.id ?? null };
    try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* storage blocked: fine */ }
  }, [libraryLoading, model, tab, prompt, settings, count, refs, first, last]);

  // ---- keep the feed fresh while anything is rendering ----
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/generate/jobs", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { jobs: JobView[]; budget: unknown; more: boolean };
      const b = readBudget(data.budget);
      if (b) setBudget(b);
      setJobs((old) => {
        const had = new Map(old.map((j) => [j.id, j]));
        // Every check comes back with newly signed picture addresses. Keep the ones already on screen,
        // or the browser would download every thumbnail again every few seconds.
        const fresh = data.jobs.map((j) => {
          const before = had.get(j.id);
          if (!before) return j;
          // the same goes for a new voice's audio: a new address would restart it under the creator's finger
          const voices = j.voices.map((v) => { const was = before.voices.find((o) => o.id === v.id); return was?.url && v.url ? { ...v, url: was.url } : v; });
          return before.refs.length === j.refs.length && before.refs.every((r) => r.url) ? { ...j, voices, refs: before.refs } : { ...j, voices };
        });
        const ids = new Set(fresh.map((j) => j.id));
        return [...fresh, ...old.filter((j) => !ids.has(j.id))].sort((a, b2) => Date.parse(b2.created_at) - Date.parse(a.created_at));
      });
    } catch { /* offline for a moment: the next tick tries again */ }
  }, []);

  useEffect(() => { setNow(Date.now()); }, []);

  useEffect(() => {
    if (!anyOpen) return;
    const poll = setInterval(refresh, 6000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [anyOpen, refresh]);

  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [refresh]);

  // ---- changing model keeps everything it can and fixes what the new model does not offer ----
  function pickModel(key: ModelKey) {
    const s = getModel(key);
    if (!s) return;
    setModel(key);
    setPickingModel(false);
    setSettings((old) => ({
      duration: clampDuration(s, old.duration),
      resolution: ratePerSec(s, old.resolution) !== null ? old.resolution : s.defaultResolution,
      aspect: s.aspects.includes(old.aspect) ? old.aspect : s.aspects[0],
      audio: old.audio,
    }));
    setRefs((old) => old.slice(0, s.maxRefs));
  }

  // ---- pictures ----
  const upload = useCallback(async (files: File[], target: Target) => {
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|avif|bmp)$/i.test(f.name));
    if (!images.length) return;
    setNotice(null);
    setUploading((n) => n + images.length);
    for (const file of images) {
      try {
        const ref = await addToLibrary(supabase, userId, file);
        setLibrary((old) => [ref, ...old.filter((r) => r.id !== ref.id)]);
        if (target === "first") setFirst(ref);
        else if (target === "last") setLast(ref);
        else setRefs((old) => (old.some((r) => r.id === ref.id) || old.length >= spec.maxRefs ? old : [...old, ref]));
      } catch (e) {
        setNotice({ bad: true, text: e instanceof Error ? e.message : "That picture did not upload." });
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }, [supabase, userId, spec.maxRefs]);

  function toggleFromLibrary(ref: RefView) {
    if (picker === "first") { setFirst(ref); setPicker(null); return; }
    if (picker === "last") { setLast(ref); setPicker(null); return; }
    setRefs((old) => (old.some((r) => r.id === ref.id) ? old.filter((r) => r.id !== ref.id) : old.length >= spec.maxRefs ? old : [...old, ref]));
  }

  async function archive(ref: RefView) {
    if (await archiveFromLibrary(supabase, ref.id)) setLibrary((old) => old.filter((r) => r.id !== ref.id));
  }

  function moveRef(from: number, to: number) {
    if (from === to) return;
    setRefs((old) => {
      const next = [...old];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  // pictures can be pasted straight in, or dropped anywhere on the left side
  function onPaste(e: React.ClipboardEvent) {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    upload(files, tab === "frames" ? (first ? "last" : "first") : "refs");
  }

  // ---- checks, in plain words, before any money is spent ----
  const rate = ratePerSec(spec, settings.resolution, provider, mode) ?? 0;
  const each = estimateUsd(spec, settings.resolution, settings.duration, provider, mode) ?? 0;
  const total = Math.round(each * count * 100) / 100;
  const mentions = useMemo(() => imageMentions(prompt), [prompt]);
  const said = useMemo(() => promptSpec(prompt), [prompt]);

  const warnings: { text: string; fix?: { label: string; run: () => void } }[] = [];
  let blocker: string | null = null;

  if (tab === "refs") {
    const missing = [...new Set(mentions.filter((n) => n < 1 || n > refs.length))].sort((a, b) => a - b);
    if (missing.length) {
      blocker = refs.length === 0
        ? `Your prompt names ${missing.map((n) => `@Image${n}`).join(", ")} but no pictures are attached.`
        : `Your prompt names ${missing.map((n) => `@Image${n}`).join(", ")} but only ${refs.length} ${refs.length === 1 ? "picture is" : "pictures are"} attached.`;
    }
    const unused = refs.map((_, i) => i + 1).filter((n) => !mentions.includes(n));
    if (refs.length && unused.length && !missing.length) {
      warnings.push({ text: unused.length === refs.length
        ? "The prompt does not name any of your pictures. Say which is which, like \"@Image1 = DANI\", or the model has to guess."
        : `The prompt never names ${unused.map((n) => `@Image${n}`).join(", ")}. The model may ignore ${unused.length === 1 ? "it" : "them"}.` });
    }
    refs.forEach((r, i) => {
      const p = refProblem(spec, r.width, r.height);
      if (p && !blocker) blocker = `Picture ${i + 1} ${p}. Swap it or pick another model.`;
    });
  } else {
    if (!first) blocker = "Add a start frame.";
    for (const [r, label] of [[first, "The start frame"], [last, "The end frame"]] as const) {
      const p = r && refProblem(spec, r.width, r.height);
      if (p && !blocker) blocker = `${label} ${p}. Swap it or pick another model.`;
    }
    if (mentions.length) warnings.push({ text: "With a start frame the model does not read @Image names. Describe what happens instead." });
  }

  const wantAspect = tab === "refs" && said.aspect && said.aspect !== settings.aspect ? said.aspect : null;
  const wantSeconds = said.seconds && said.seconds !== settings.duration ? said.seconds : null;
  if (wantAspect || wantSeconds) {
    const canAspect = !wantAspect || spec.aspects.includes(wantAspect);
    const canSeconds = !wantSeconds || (wantSeconds >= spec.duration.min && wantSeconds <= spec.duration.max);
    const prompted = [said.aspect && tab === "refs" ? said.aspect : null, said.seconds ? `${said.seconds}s` : null].filter(Boolean).join(", ");
    const set = [tab === "refs" ? settings.aspect : null, `${settings.duration}s`].filter(Boolean).join(", ");
    warnings.unshift({
      text: `Your prompt says ${prompted}. The settings below say ${set}. The settings win.`,
      fix: canAspect && canSeconds ? {
        label: "Match the prompt",
        run: () => setSettings((old) => ({ ...old, aspect: wantAspect ?? old.aspect, duration: wantSeconds ?? old.duration })),
      } : undefined,
    });
  }

  if (!blocker && !prompt.trim()) blocker = "Write a prompt.";
  if (!blocker && prompt.trim().length > spec.promptMax) {
    blocker = `This prompt is ${prompt.trim().length.toLocaleString("en-US")} characters. ${spec.name} takes ${spec.promptMax.toLocaleString("en-US")} at most.`;
  }
  if (!blocker && total > budget.left + 0.00001) {
    blocker = budget.limited_by === "team" && budget.left <= 0
      ? "The team's budget for this month is used up. Tell your manager."
      : `This is ${usd(total)} and you have ${usd(budget.left)} left this month. Make it shorter, lower the resolution${count > 1 ? ", make fewer clips" : ""}, or ask your manager to raise your cap.`;
  }
  if (!ready) blocker = "Generating is not switched on yet.";
  if (!budget.can_use) blocker = "You do not have access yet. Ask your manager for an invite.";

  // ---- send ----
  async function generate() {
    if (blocker || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch("/api/generate/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model, mode, prompt, count,
          refs: mode === "reference" ? refs.map((r) => r.id) : [],
          firstFrame: mode === "frames" ? first?.id : undefined,
          lastFrame: mode === "frames" ? last?.id : undefined,
          duration: settings.duration, resolution: settings.resolution, aspect: settings.aspect, audio: settings.audio,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { jobs?: JobView[]; budget?: unknown; refused?: string | null; error?: string };
      if (!res.ok) {
        setNotice({ bad: true, text: data.error ?? "That did not send. Try again." });
      } else {
        const made = data.jobs ?? [];
        const b = readBudget(data.budget);
        if (b) setBudget(b);
        setJobs((old) => [...made, ...old.filter((j) => !made.some((m) => m.id === j.id))]);
        setNow(Date.now());
        if (data.refused) setNotice({ bad: true, text: made.length ? `${made.length} of ${count} sent. ${data.refused}` : data.refused });
        else if (made.every((j) => j.status === "failed") && made.length) setNotice({ bad: true, text: made[0].error ?? "The clip could not be sent. Not charged." });
      }
    } catch {
      setNotice({ bad: true, text: "Could not reach the generator. Check your connection and try again." });
    } finally {
      setSending(false);
    }
  }

  // ---- changing a clip's voice ----
  async function openVoice(job: JobView) {
    setVoiceFor(job);
    setVoiceError(null);
    if (voiceList) return;
    try {
      const res = await fetch("/api/generate/voices", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { voices?: VoiceOption[]; error?: string };
      if (res.ok && data.voices) setVoiceList(data.voices);
      else setVoiceError(data.error ?? "Could not load the voices. Close this and try again.");
    } catch {
      setVoiceError("Could not reach the generator. Check your connection and try again.");
    }
  }

  async function changeVoice(v: VoiceOption) {
    const job = voiceFor;
    if (!job || voiceBusy) return;
    setVoiceBusy(true);
    setVoiceError(null);
    try {
      const res = await fetch("/api/generate/voice", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job: job.id, voiceId: v.id }),
      });
      const data = (await res.json().catch(() => ({}))) as { track?: VoiceTrack; budget?: unknown; error?: string };
      if (!res.ok || !data.track) {
        setVoiceError(data.error ?? "That did not send. Try again.");
      } else {
        const track = data.track;
        const b = readBudget(data.budget);
        if (b) setBudget(b);
        setJobs((old) => old.map((j) => (j.id === job.id ? { ...j, voices: [...j.voices.filter((t) => t.id !== track.id), track] } : j)));
        setNow(Date.now());
        setLastVoice(v.id);
        try { window.localStorage.setItem(VOICE_KEY, v.id); } catch { /* storage blocked: fine */ }
        setVoiceFor(null);
      }
    } catch {
      setVoiceError("Could not reach the generator. Check your connection and try again.");
    } finally {
      setVoiceBusy(false);
    }
  }

  // ---- feed actions ----
  function reuse(job: JobView) {
    const s = getModel(job.model) ?? spec;
    const byId = new Map(library.map((r) => [r.id, r]));
    const back = (r: JobView["refs"][number]): RefView => byId.get(r.id) ?? { id: r.id, name: "", width: 0, height: 0, url: r.url };
    setModel(s.key);
    setPrompt(job.prompt);
    setSettings({
      duration: clampDuration(s, job.seconds),
      resolution: ratePerSec(s, job.settings?.resolution) !== null ? job.settings.resolution : s.defaultResolution,
      aspect: s.aspects.includes(job.settings?.aspect) ? job.settings.aspect : s.aspects[0],
      audio: job.settings?.audio !== false,
    });
    if (job.mode === "frames") {
      setTab("frames");
      const f = job.refs.find((r) => r.role === "first"), l = job.refs.find((r) => r.role === "last");
      setFirst(f ? back(f) : null);
      setLast(l ? back(l) : null);
    } else {
      setTab("refs");
      setRefs(job.refs.filter((r) => r.role === "ref").map(back));
    }
    setNotice(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    promptRef.current?.focus();
  }

  async function hide(job: JobView) {
    setJobs((old) => old.filter((j) => j.id !== job.id));
    try {
      const res = await fetch("/api/generate/hide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: job.id }) });
      if (!res.ok) throw new Error("hide");
    } catch {
      setJobs((old) => [...old, job].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
    }
  }

  async function loadMore() {
    const oldest = jobs[jobs.length - 1];
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/generate/jobs?before=${encodeURIComponent(oldest.created_at)}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { jobs: JobView[]; more: boolean };
        setJobs((old) => [...old, ...data.jobs.filter((j) => !old.some((o) => o.id === j.id))]);
        setMore(data.more);
      }
    } catch { /* leave the button there to try again */ }
    setLoadingMore(false);
  }

  const seg = (on: boolean) =>
    `flex-1 rounded-md px-2 py-1.5 text-center text-sm transition-colors ${on ? "bg-ink text-bg" : "text-ink-2 hover:bg-panel-2 hover:text-ink"}`;
  const tile = "flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-2 font-mono text-[11px] text-ink-2 transition-colors hover:border-ink hover:text-ink";

  const frameSlot = (which: "first" | "last", ref: RefView | null, clear: () => void) => (
    <div className="flex flex-col items-start gap-1">
      {ref ? (
        <div className="relative h-16 w-16 overflow-hidden rounded-lg border border-line-2 bg-bg">
          {ref.url ? <img src={ref.url} alt="" className="h-full w-full object-cover" /> : null}
          <button type="button" onClick={clear} aria-label={`Remove the ${which === "first" ? "start" : "end"} frame`}
            className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded bg-bg/90 text-xs text-ink-2 hover:text-rose">×</button>
        </div>
      ) : (
        <button type="button" onClick={() => setPicker(which)} className={tile}><span className="text-lg leading-none">+</span>Add</button>
      )}
      <span className="font-mono text-[11px] text-ink-3">{which === "first" ? "Start frame" : "End frame (optional)"}</span>
    </div>
  );

  return (
    <div className="mx-auto grid max-w-[1680px] gap-5 p-4 lg:grid-cols-[420px_minmax(0,1fr)] lg:p-6">
      {/* ================= left: what to make ================= */}
      <section
        aria-label="Make a clip" onPaste={onPaste}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          setDropping(false);
          const files = [...e.dataTransfer.files];
          if (!files.length) return;
          e.preventDefault();
          upload(files, tab === "frames" ? (first ? "last" : "first") : "refs");
        }}
        className={`card flex flex-col overflow-hidden lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] ${dropping ? "border-accent" : ""}`}
      >
        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {/* model */}
          <div>
            <button type="button" onClick={() => setPickingModel(!pickingModel)} aria-expanded={pickingModel}
              className="flex w-full items-center gap-3 rounded-lg border border-line-2 bg-panel-2 px-3 py-2.5 text-left transition-colors hover:border-ink">
              <div className="min-w-0 flex-1">
                <div className="label">Model</div>
                <div className="truncate text-sm font-medium">{spec.name}</div>
              </div>
              <span className="num font-mono text-xs text-ink-2">{usdRate(rate)} a second</span>
              <span aria-hidden className={`text-ink-3 transition-transform ${pickingModel ? "rotate-90" : ""}`}>›</span>
            </button>
            {pickingModel && (
              <div className="mt-2 space-y-1.5" role="radiogroup" aria-label="Model">
                {MODELS.map((m) => {
                  const { low, high } = rateRange(m, provider);
                  return (
                    <button key={m.key} type="button" role="radio" aria-checked={m.key === model} onClick={() => pickModel(m.key)}
                      className={`block w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${m.key === model ? "border-ink bg-panel-2" : "border-line hover:border-line-2"}`}>
                      <div className="flex items-baseline gap-2">
                        <span className="text-sm font-medium">{m.name}</span>
                        <span className="font-mono text-[11px] text-ink-3">{m.maker}</span>
                        <span className="num ml-auto font-mono text-xs text-ink-2">{low === high ? usdRate(low) : `${usdRate(low)} to ${usdRate(high)}`} /s</span>
                      </div>
                      <div className="mt-1 text-xs leading-relaxed text-ink-2">{m.line}</div>
                      <div className="mt-1 font-mono text-[11px] text-ink-3">
                        {m.resolutions.map((r) => r.key).join(", ")} · {m.duration.min} to {m.duration.max}s · up to {m.maxRefs} pictures
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* pictures */}
          <div>
            <div className="mb-2 flex gap-1 rounded-lg border border-line p-1" role="tablist" aria-label="How to use pictures">
              <button type="button" role="tab" aria-selected={tab === "refs"} onClick={() => setTab("refs")} className={seg(tab === "refs")}>Reference pictures</button>
              <button type="button" role="tab" aria-selected={tab === "frames"} onClick={() => setTab("frames")} className={seg(tab === "frames")}>Start and end frame</button>
            </div>
            {tab === "refs" ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {refs.map((r, i) => {
                    const p = refProblem(spec, r.width, r.height);
                    return (
                      <div key={r.id} className="flex flex-col items-start gap-1"
                        draggable onDragStart={() => setDragFrom(i)} onDragEnd={() => setDragFrom(null)}
                        onDragOver={(e) => { if (dragFrom !== null) { e.preventDefault(); e.stopPropagation(); } }}
                        onDrop={(e) => { if (dragFrom !== null) { e.preventDefault(); e.stopPropagation(); moveRef(dragFrom, i); setDragFrom(null); } }}>
                        <div className={`relative h-16 w-16 overflow-hidden rounded-lg border bg-bg ${p ? "border-rose" : dragFrom === i ? "border-accent opacity-50" : "border-line-2"}`}>
                          <button type="button" onClick={() => promptRef.current?.insert(`@Image${i + 1}`)} title={`Put @Image${i + 1} in the prompt`} className="block h-full w-full cursor-pointer">
                            {r.url ? <img src={r.url} alt={r.name} draggable={false} className="h-full w-full object-cover" /> : null}
                          </button>
                          <button type="button" onClick={() => setRefs((old) => old.filter((x) => x.id !== r.id))} aria-label={`Remove picture ${i + 1}`}
                            className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded bg-bg/90 text-xs text-ink-2 hover:text-rose">×</button>
                        </div>
                        <span className={`font-mono text-[11px] ${p ? "text-rose" : "text-ink-2"}`}>@Image{i + 1}</span>
                      </div>
                    );
                  })}
                  {Array.from({ length: Math.max(0, uploading) }).map((_, i) => (
                    <div key={`u${i}`} className="flex h-16 w-16 items-center justify-center rounded-lg border border-line bg-panel-2 font-mono text-[11px] text-ink-3">Adding…</div>
                  ))}
                  {refs.length < spec.maxRefs && (
                    <button type="button" onClick={() => setPicker("refs")} className={tile}><span className="text-lg leading-none">+</span>Add</button>
                  )}
                </div>
                <p className="mt-2 font-mono text-[11px] leading-5 text-ink-3">
                  {refs.length
                    ? "Tap a picture to name it in the prompt. Drag to reorder."
                    : "Character sheets, location plates, the opening frame. Drop, paste or add them. No pictures is fine too."}
                </p>
              </>
            ) : (
              <>
                <div className="flex flex-wrap gap-4">
                  {frameSlot("first", first, () => setFirst(null))}
                  {frameSlot("last", last, () => setLast(null))}
                  {uploading > 0 && <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-line bg-panel-2 font-mono text-[11px] text-ink-3">Adding…</div>}
                </div>
                <p className="mt-2 font-mono text-[11px] leading-5 text-ink-3">The clip opens on the start frame and takes its shape from it.</p>
              </>
            )}
          </div>

          {/* prompt */}
          <PromptBox ref={promptRef} value={prompt} onChange={setPrompt} attached={tab === "refs" ? refs.length : 0} max={spec.promptMax}
            placeholder={tab === "refs" ? "Paste your prompt block here." : "Say what happens after the start frame."}
            hint={tab === "refs" ? "Name pictures as @Image1, @Image2" : "Describe the motion, the camera and the sound"} />

        </div>

        {/* Always in view: anything that can waste money, the settings that set the price, the price, the button. */}
        <div className="space-y-3 border-t border-line bg-panel p-4">
          {warnings.map((w, i) => (
            <div key={i} className="rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-xs leading-relaxed text-amber">
              {w.text}
              {w.fix && <button type="button" onClick={w.fix.run} className="ml-2 font-medium text-ink underline underline-offset-4">{w.fix.label}</button>}
            </div>
          ))}
          {notice && (
            <div role="status" className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${notice.bad ? "border-rose/40 bg-rose/10 text-rose" : "border-sky/40 bg-sky/10 text-sky"}`}>{notice.text}</div>
          )}

          <div className={`grid gap-2 ${tab === "refs" ? "grid-cols-[0.75fr_1.35fr_0.9fr]" : "grid-cols-[0.75fr_1.35fr]"}`}>
            <label className="block">
              <span className="label">Length</span>
              <select value={settings.duration} onChange={(e) => setSettings({ ...settings, duration: Number(e.target.value) })} className="select num mt-1 py-1.5 font-mono">
                {Array.from({ length: spec.duration.max - spec.duration.min + 1 }, (_, i) => spec.duration.min + i).map((n) => <option key={n} value={n}>{n}s</option>)}
              </select>
            </label>
            <label className="block">
              <span className="label">Resolution</span>
              <select value={settings.resolution} onChange={(e) => setSettings({ ...settings, resolution: e.target.value as Resolution })} className="select num mt-1 py-1.5 font-mono">
                {spec.resolutions.map((r) => <option key={r.key} value={r.key}>{r.key} · {usdRate(ratePerSec(spec, r.key, provider, mode) ?? r.usdPerSec)}/s</option>)}
              </select>
            </label>
            {tab === "refs" && (
              <label className="block">
                <span className="label">Shape</span>
                <span className="relative mt-1 block">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2"><ShapeGlyph aspect={settings.aspect} /></span>
                  <select value={settings.aspect} onChange={(e) => setSettings({ ...settings, aspect: e.target.value as Aspect })} className="select num py-1.5 pl-9 font-mono">
                    {spec.aspects.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </span>
              </label>
            )}
          </div>

          <div className="flex items-center justify-between gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" checked={settings.audio} onChange={(e) => setSettings({ ...settings, audio: e.target.checked })} className="h-4 w-4 accent-[#efeef5]" />
              Sound
            </label>
            <div className="flex items-center gap-2">
              <span className="label">Clips</span>
              <div className="flex items-center rounded-lg border border-line-2">
                <button type="button" onClick={() => setCount(Math.max(1, count - 1))} disabled={count <= 1} aria-label="Fewer clips" className="h-8 w-8 text-ink-2 hover:text-ink disabled:opacity-30">−</button>
                <span className="num w-8 text-center font-mono text-sm">{count}</span>
                <button type="button" onClick={() => setCount(Math.min(MAX_BATCH, count + 1))} disabled={count >= MAX_BATCH} aria-label="More clips" className="h-8 w-8 text-ink-2 hover:text-ink disabled:opacity-30">+</button>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-baseline text-sm">
              <span className="text-ink-2">{count > 1 ? `${count} × ` : ""}{settings.duration}s of {spec.name} at {settings.resolution}</span>
              <span className="leader mx-2" />
              <span className="num font-mono">{usd(total)}</span>
            </div>
            <div className="mt-1 flex items-baseline font-mono text-xs text-ink-3">
              <span>Left this month</span>
              <span className="leader mx-2" />
              <span className="num">{usd(budget.left)}{budget.cap !== null ? ` of ${usd(budget.cap)}` : ""}</span>
            </div>
          </div>
          <div>
            {blocker && <p className="mb-2 text-xs leading-relaxed text-amber">{blocker}</p>}
            <button type="button" onClick={generate} disabled={!!blocker || sending} className="btn-primary btn-lg w-full disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-ink">
              {sending ? "Sending…" : `Generate · ${usd(total)}`}
            </button>
          </div>
        </div>
      </section>

      {/* ================= right: what was made ================= */}
      <section aria-label="Your clips" className="min-w-0">
        <div className="mb-4 flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-medium">Your clips</h1>
          <span className="font-mono text-xs text-ink-3">
            {!anyOpen ? "Newest first" : jobs.some((j) => open(j.status)) ? `${jobs.filter((j) => open(j.status)).length} rendering` : "Changing a voice"}
          </span>
          <span className="num ml-auto font-mono text-xs text-ink-3">{usd(budget.used)} spent this month</span>
        </div>
        {jobs.length === 0 ? (
          <div className="card flex min-h-[50vh] flex-col items-center justify-center p-10 text-center">
            <div className="text-lg font-medium">Nothing made yet</div>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-2">
              Add your pictures, paste a prompt block, check the price, press Generate. Clips land here and stay for 14 days.
            </p>
          </div>
        ) : (
          <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {jobs.map((j) => <JobCard key={j.id} job={j} now={now} onReuse={reuse} onHide={hide} onVoice={voice.on ? openVoice : undefined} />)}
          </div>
        )}
        {more && jobs.length > 0 && (
          <div className="mt-6 text-center">
            <button type="button" onClick={loadMore} disabled={loadingMore} className="btn-ghost">{loadingMore ? "Loading…" : "Show older clips"}</button>
          </div>
        )}
      </section>

      {voiceFor && (
        <VoicePicker job={voiceFor} voices={voiceList} error={voiceError} busy={voiceBusy} rate={voice.usdPerMin} left={budget.left}
          lastId={lastVoice} onPick={changeVoice} onClose={() => setVoiceFor(null)} />
      )}

      {picker && (
        <RefPicker
          title={picker === "refs" ? "Your pictures" : picker === "first" ? "Pick a start frame" : "Pick an end frame"}
          library={library} loading={libraryLoading} multi={picker === "refs"} max={spec.maxRefs} uploading={uploading}
          selected={picker === "refs" ? refs.map((r) => r.id) : picker === "first" ? (first ? [first.id] : []) : (last ? [last.id] : [])}
          onToggle={toggleFromLibrary} onUpload={(files) => upload(files, picker)} onArchive={archive} onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
