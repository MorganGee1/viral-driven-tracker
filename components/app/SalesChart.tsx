"use client";
import { useRef, useState } from "react";
import type { Tone } from "@/lib/util";

/** One day on the chart. Everything a reader sees is already worded by the server. */
export type TrendPoint = {
  day: string;
  label: string;              // "19 Nov"
  long: string;               // "Thu 19 Nov"
  value: number;
  text: string;               // "£31.14"
  sub: string;                // "2 purchases, 37 clicks"
  step: number | null;        // sales against the day before (null on the first day)
  stepText: string | null;    // "£12.40 more than the day before"
  before: number | null;      // the same day of the comparison dates, when there is one
  beforeLabel: string | null; // "19 Oct"
  beforeText: string | null;  // "£12.40"
};

const INK: Record<Tone, string> = { up: "text-up", down: "text-down", flat: "text-ink-2", none: "text-ink-2" };
const DOT: Record<Tone, string> = { up: "bg-up", down: "bg-down", flat: "bg-ink-2", none: "bg-ink-2" };

/**
 * Sales per day, drawn to be read: money up the side, dates along the bottom, a dot on every day
 * (or, when sales come only a few a week, a bar for each day that had any).
 * Point anywhere on it (mouse, finger or arrow keys) and it snaps to the nearest day and says what that
 * day sold, how much that was up or down on the day before, and what the same day of the earlier dates did.
 * The line is green when the whole period beat the earlier dates and red when it fell short.
 * The dashed line is those earlier dates. The best day is labelled, so a jump is visible without pointing.
 */
export function SalesChart({ points, max, ticks, tone, form, best, jump, compare, summary }: {
  points: TrendPoint[]; max: number; ticks: { at: number; label: string }[]; tone: Tone; form: "line" | "bars";
  best: number | null; jump: string | null; compare: string | null; summary: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const n = points.length;
  const empty = points.every((p) => !(p.value > 0) && !((p.before ?? 0) > 0));
  if (!n || empty) {
    return <div className="flex h-28 items-center justify-center rounded-xl bg-panel text-sm text-ink-3">No sales in these dates yet. The chart shows up with the first one.</div>;
  }

  const bars = form === "bars";
  // a line runs edge to edge; bars each sit in the middle of their own slot
  const x = (i: number) => (bars ? ((i + 0.5) / n) * 100 : n === 1 ? 50 : (i / (n - 1)) * 100);
  // the top tenth is headroom, so the highest day and its label never touch the frame
  const y = (v: number) => 100 - (Math.max(0, v) / max) * 90;
  const line = (vals: number[]) => (vals.length === 1 ? `0,${y(vals[0])} 100,${y(vals[0])}` : vals.map((v, i) => `${x(i)},${y(v)}`).join(" "));
  const now = line(points.map((p) => p.value));
  const wasVals = points.filter((p) => p.before !== null).map((p) => p.before as number);
  const was = !bars && wasVals.length > 1 ? line(wasVals) : "";

  const at = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const rel = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setHover(bars ? Math.min(n - 1, Math.floor(rel * n)) : n === 1 ? 0 : Math.round(rel * (n - 1)));
  };
  const p = hover === null ? null : points[hover];
  const hx = hover === null ? 0 : x(hover);
  // dates along the bottom, always including the first and the last: about six on a wide screen, three on a phone
  const marksFor = (count: number) => {
    const every = Math.max(1, Math.ceil((n - 1) / count));
    return points.map((_, i) => i).filter((i) => i === n - 1 || (i % every === 0 && n - 1 - i >= every * 0.6));
  };
  const dots = !bars && n <= 62;
  const peak = best !== null && hover === null ? points[best] : null;
  // the best day's label sits beside its dot, on whichever side the line falls away faster, so it never covers the line
  const drop = (from: number, to: number) => (best === null ? 0 : points[best].value - Math.max(0, ...points.slice(Math.max(0, from), Math.max(0, to)).map((q) => q.value)));
  const labelLeft = best !== null && (x(best) > 76 || (x(best) > 24 && drop(best - 4, best) >= drop(best + 1, best + 5)));

  return (
    <figure className="rounded-xl bg-panel p-4 sm:p-5">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <span className="text-[15px] font-medium">Sales per day</span>
        <span className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-ink-3">
          {was && compare && <span className="flex items-center gap-2"><span className={`h-0.5 w-5 rounded-full ${DOT[tone]}`} />These dates</span>}
          {was && compare && <span className="flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-ink-3" /><span className="first-letter:uppercase">{compare}</span></span>}
        </span>
      </figcaption>

      <div className="mt-5 flex">
        {/* money up the side */}
        <div className="relative w-12 shrink-0 sm:w-14" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t.at} className="num absolute right-2 -translate-y-1/2 whitespace-nowrap text-xs text-ink-3" style={{ top: `${y(t.at)}%` }}>{t.label}</span>
          ))}
        </div>

        <div
          ref={box}
          role="img"
          aria-label={summary}
          tabIndex={0}
          className="relative h-56 min-w-0 flex-1 cursor-crosshair touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-72"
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
          {ticks.map((t) => <div key={t.at} className={`pointer-events-none absolute inset-x-0 border-t ${t.at === 0 ? "border-line-2" : "border-line"}`} style={{ top: `${y(t.at)}%` }} />)}
          {bars ? points.map((d, i) => d.value > 0 && (
            <span key={d.day} className={`pointer-events-none absolute bottom-0 -translate-x-1/2 rounded-t-[4px] transition-opacity ${DOT[tone]} ${hover === null || hover === i ? "" : "opacity-45"}`}
              style={{ left: `${x(i)}%`, width: `min(24px, ${(62 / n).toFixed(2)}%)`, height: `${100 - y(d.value)}%` }} />
          )) : (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={`pointer-events-none absolute inset-0 h-full w-full overflow-visible ${INK[tone]}`} aria-hidden="true">
              <polygon points={`0,100 ${now} 100,100`} fill="currentColor" opacity="0.1" />
              {was && <polyline points={was} fill="none" className="stroke-ink-3" strokeWidth="1.5" strokeDasharray="5 5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
              <polyline points={now} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
          )}

          {/* a dot on every day (on a phone only when there is room for them) */}
          {dots && points.map((d, i) => (
            <span key={d.day} className={`pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel ${DOT[tone]} ${n > 16 ? "hidden sm:block" : ""}`}
              style={{ left: `${x(i)}%`, top: `${y(d.value)}%` }} />
          ))}

          {/* the best day says so without being pointed at */}
          {peak && best !== null && (
            <>
              {!bars && <span className={`pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel ${DOT[tone]}`} style={{ left: `${x(best)}%`, top: `${y(peak.value)}%` }} />}
              <span className={`pointer-events-none absolute -translate-y-[85%] whitespace-nowrap rounded-md bg-panel-2 px-2 py-1 text-xs leading-4 text-ink-2 ${labelLeft ? "-translate-x-[calc(100%+12px)]" : "translate-x-3"}`}
                style={{ left: `${x(best)}%`, top: `${y(peak.value)}%` }}>
                Best day <span className="num font-medium text-ink">{peak.text}</span> {peak.label}
              </span>
            </>
          )}

          {p && (
            <>
              <div className={`pointer-events-none absolute inset-y-0 w-px ${bars ? "bg-line-2" : "bg-ink-3"}`} style={{ left: `${hx}%` }} />
              {!bars && p.before !== null && <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-3 bg-panel" style={{ left: `${hx}%`, top: `${y(p.before)}%` }} />}
              {!bars && <span className={`pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-panel ${DOT[tone]}`} style={{ left: `${hx}%`, top: `${y(p.value)}%` }} />}
              {/* beside the day on a wide screen; on a phone it takes the corner away from the day, so it never runs off the edge */}
              <div
                className={`pointer-events-none absolute top-0 z-20 w-max max-w-[min(18rem,100%)] rounded-xl border border-line-2 bg-bg px-3.5 py-3 shadow-lg shadow-black/50 sm:left-[var(--at)] ${hx > 50 ? "max-sm:left-0" : "max-sm:right-0"} ${hx > 55 ? "sm:-translate-x-full" : ""}`}
                style={{ "--at": `calc(${hx}% + ${hx > 55 ? -14 : 14}px)` } as React.CSSProperties}
              >
                <div className="text-xs text-ink-3">{p.long}</div>
                <div className="num mt-1 text-2xl font-medium leading-7">{p.text}</div>
                {p.stepText && (
                  <div className={`mt-1 text-[13px] ${p.step! > 0 ? "text-up" : p.step! < 0 ? "text-down" : "text-ink-3"}`}>
                    <span aria-hidden="true">{p.step! > 0 ? "▲ " : p.step! < 0 ? "▼ " : ""}</span>{p.stepText}
                  </div>
                )}
                <div className="mt-1 text-[13px] text-ink-2">{p.sub}</div>
                {p.beforeText && (
                  <div className="mt-2 flex items-center gap-2 border-t border-line pt-2 text-[13px] text-ink-3">
                    <span className="w-4 border-t-2 border-dashed border-ink-3" />
                    <span className="num text-ink-2">{p.beforeText}</span> on {p.beforeLabel}
                  </div>
                )}
              </div>
            </>
          )}
          <span className="sr-only" aria-live="polite">{p ? `${p.long}: ${p.text}. ${p.stepText ?? ""}. ${p.sub}.${p.beforeText ? ` ${p.beforeText} on ${p.beforeLabel}.` : ""}` : ""}</span>
        </div>
      </div>

      {/* dates along the bottom */}
      <div className="relative ml-12 mt-2 h-5 sm:ml-14" aria-hidden="true">
        {([[3, "sm:hidden"], [6, "hidden sm:block"]] as const).map(([count, show]) => marksFor(count).map((i) => (
          <span key={`${count}-${i}`} className={`num absolute whitespace-nowrap text-xs text-ink-3 ${show} ${bars ? "-translate-x-1/2" : i === 0 ? "" : i === n - 1 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: `${bars ? Math.min(94, Math.max(6, x(i))) : x(i)}%` }}>{points[i].label}</span>
        )))}
      </div>

      <p className="mt-3 border-t border-line pt-3 text-sm text-ink-3">
        {jump && <><span>Biggest jump:</span> <span className="text-ink-2">{jump}.</span>{" "}</>}
        {bars ? "Each bar is one day. Point at a day to read it." : "Point at any day to read it."}
      </p>
    </figure>
  );
}
