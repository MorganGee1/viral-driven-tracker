"use client";
import { useId, useRef, useState } from "react";
import type { Tone } from "@/lib/util";

/** One day on the chart. Everything a reader sees is already worded by the server. */
export type TrendPoint = {
  day: string;
  label: string;          // "19 Nov"
  value: number;
  text: string;           // "£31.14"
  sub: string;            // "2 purchases, 37 clicks"
  before: number | null;  // the same day of the comparison dates, when there is one
  beforeText: string | null; // "19 Oct: £12.40"
  /** Where the line is drawn. The day's sales, or a 7-day average when most days have none (see lib/trend.ts). */
  plot: number;
  plotBefore: number | null;
};

/**
 * A smooth line through the points. Each bend is held between its two neighbours, so the curve never
 * swings below zero or above a peak that is not there.
 */
function curve(pts: [number, number][] | number[][]): string {
  if (pts.length === 1) return `M0,${pts[0][1]} L100,${pts[0][1]}`;
  const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) / 6, p1[1], p2[1]);
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) / 6, p1[1], p2[1]);
    d += ` C${(p1[0] + (p2[0] - p1[0]) / 3).toFixed(3)},${c1y.toFixed(3)} ${(p2[0] - (p2[0] - p1[0]) / 3).toFixed(3)},${c2y.toFixed(3)} ${p2[0].toFixed(3)},${p2[1].toFixed(3)}`;
  }
  return d;
}

const INK: Record<Tone, string> = { up: "text-up", down: "text-down", flat: "text-ink-2", none: "text-ink-2" };
const DOT: Record<Tone, string> = { up: "bg-up", down: "bg-down", flat: "bg-ink-2", none: "bg-ink-2" };

/**
 * Sales per day, drawn behind the big figure and ending just under it. Its colour is the answer to "up or down?": green when the
 * total beat the dates before, red when it fell short, grey when there is nothing to compare with.
 * The dashed line is those earlier dates. Move across it (mouse, finger or arrow keys) to read a day:
 * the reading shows at the top right of the column (the box is wider than the column, hence the cqw sums).
 */
export function HeroChart({ points, max, tone, summary }: { points: TrendPoint[]; max: number; tone: Tone; summary: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const wash = useId();
  const n = points.length;
  const flat = points.every((p) => !(p.value > 0) && !((p.before ?? 0) > 0));
  if (!n || flat) return null;

  // zero sits just above the bottom edge and the peak leaves a little headroom
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 97 - (Math.max(0, v) / max) * 87;
  const now = curve(points.map((p, i) => [x(i), y(p.plot)]));
  const was = points.filter((p) => p.plotBefore !== null).map((p, i) => [x(i), y(p.plotBefore as number)] as [number, number]);
  const before = was.length > 1 ? curve(was) : "";

  const at = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const rel = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setHover(n === 1 ? 0 : Math.round(rel * (n - 1)));
  };
  const p = hover === null ? null : points[hover];
  const hx = hover === null ? 0 : x(hover);
  const last = points[n - 1];

  return (
    <div
      ref={box}
      role="img"
      aria-label={summary}
      tabIndex={0}
      className="absolute inset-0 touch-pan-y select-none outline-none"
      onPointerMove={(e) => at(e.clientX)}
      onPointerDown={(e) => at(e.clientX)}
      onPointerLeave={() => setHover(null)}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setHover((h) => Math.min(n - 1, Math.max(0, (h ?? n - 1) + (e.key === "ArrowRight" ? 1 : -1))));
      }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={`pointer-events-none absolute inset-0 h-full w-full ${INK[tone]}`} aria-hidden="true">
        <defs>
          {/* the fill under the line fades out towards the bottom edge */}
          <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.3" />
            <stop offset="0.6" stopColor="currentColor" stopOpacity="0.12" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${now} L100,100 L0,100 Z`} fill={`url(#${wash})`} />
        {before && <path d={before} fill="none" className="stroke-ink-3/70" strokeWidth="1.25" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />}
        <path d={now} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* where the line stands today */}
      {!p && n > 1 && <div className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-full -translate-y-1/2 rounded-full ${DOT[tone]}`} style={{ left: "100%", top: `${y(last.plot)}%` }} />}
      {p && (
        <>
          <div className="pointer-events-none absolute inset-y-0 w-px bg-line-2" style={{ left: `${hx}%` }} />
          <div className={`pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-bg ${DOT[tone]}`} style={{ left: `${hx}%`, top: `${y(p.plot)}%` }} />
          <div className="pointer-events-none absolute right-[calc(50vw-50cqw)] top-0 z-20 w-max max-w-[80vw] rounded-xl border border-line-2 bg-panel px-3.5 py-2.5 text-right shadow-lg shadow-black/40 md:right-[calc(50vw-50cqw-34px)]">
            <div className="text-xs text-ink-3">{p.label}</div>
            <div className="num mt-0.5 text-lg font-medium leading-6">{p.text}</div>
            <div className="text-xs text-ink-2">{p.sub}</div>
            {p.beforeText && <div className="mt-1 border-t border-line pt-1 text-xs text-ink-3">{p.beforeText}</div>}
          </div>
        </>
      )}
      <span className="sr-only" aria-live="polite">{p ? `${p.label}: ${p.text}. ${p.sub}.${p.beforeText ? ` ${p.beforeText}.` : ""}` : ""}</span>
    </div>
  );
}
