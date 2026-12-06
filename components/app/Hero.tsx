import type { ReactNode } from "react";
import { Delta, DeltaPoints } from "@/components/app/Delta";
import { HeroChart } from "@/components/app/HeroChart";
import type { Trend } from "@/lib/trend";
import { conversion, fmtDay, money, moneyParts, num } from "@/lib/util";

/**
 * The top of every overview: one sales figure, very large, on top of its own chart.
 * The chart is green when sales beat the dates before and red when they fell short.
 *
 * The figure is sized from how many characters it has, so "$285,276.93" and "£41.20" both fill the
 * width they are given, on a phone as well as a wide screen.
 */
export function Hero({ label, cur, trend, through, filters, note, size = "lg" }: {
  label: string;           // "Sales, last 30 days"
  cur: string;
  trend: Trend;
  through: string | null;
  filters?: ReactNode;     // date and other dropdowns, top right
  note?: ReactNode;        // one quiet line under the comparison
  size?: "lg" | "md";
}) {
  const m = moneyParts(trend.total.sales, cur);
  // how wide the figure is, counted in digit widths: the symbol and the pence are set smaller
  const units = m.symbol.length * 0.5 + m.whole.replace(/,/g, "").length + (m.whole.match(/,/g)?.length ?? 0) * 0.45 + 1.45;
  const cap = size === "lg" ? "11.5rem" : "7.5rem";
  const empty = !(trend.total.sales > 0) && !(trend.total.clicks > 0);
  return (
    <section aria-label={label} className="@container relative isolate">
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="text-[15px] text-ink-2">{label}</h1>
        {filters}
      </div>
      {/* the figure, with its chart behind it: the chart runs the full width of the screen (from the rail to the right edge) and ends just under the figure */}
      <div className={`relative ${size === "lg" ? "mt-3 pb-5 pt-8 md:pb-7 md:pt-12" : "mt-2 pb-4 pt-6 md:pb-5 md:pt-8"}`}>
        <div className="absolute inset-y-0 left-[calc(50%-50vw)] right-[calc(50%-50vw)] md:left-[calc(50%-50vw+34px)] md:right-[calc(50%-50vw+34px)]">
          <HeroChart points={trend.points} max={trend.max} tone={trend.tone} summary={trend.summary} />
        </div>
        <div className="figure pointer-events-none relative z-10 flex items-baseline whitespace-nowrap" style={{ fontSize: `clamp(2.75rem, calc((100vw - 2rem) / ${(units * 0.56).toFixed(2)}), ${cap})` }}>
          <span className="mr-[0.06em] text-[0.5em] text-ink-2">{m.symbol}</span>
          <span>{m.whole}</span>
          <span className="text-[0.42em] text-ink-2">.{m.fraction}</span>
        </div>
      </div>
      <p className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[15px]">
        {trend.before && trend.compare
          ? <span><Delta now={trend.total.sales} before={trend.before.sales} className="font-medium" /><span className={trend.tone === "up" ? "text-up" : trend.tone === "down" ? "text-down" : "text-ink-2"}> vs {trend.compare}</span></span>
          : <span className="text-ink-2">{!through ? "No sales reported yet" : empty ? "Nothing sold in these dates" : "Nothing earlier to compare with yet"}</span>}
        {through && <span className="text-ink-3">data through {fmtDay(through)}</span>}
      </p>
      {note && <p className="mt-1.5 text-sm text-ink-3">{note}</p>}
    </section>
  );
}

export type Stat = { label: string; value: string; change?: ReactNode; sub?: string };

/** The row of supporting numbers under the figure: one box, split into cells. */
export function StatStrip({ stats }: { stats: Stat[] }) {
  const n = stats.length;
  // three sit side by side even on a phone; four and five go two to a row, with the fifth across both
  const cols = n <= 3 ? "grid-cols-3" : n === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2 lg:grid-cols-5";
  return (
    <dl className={`grid overflow-hidden rounded-2xl border border-line bg-panel ${cols}`}>
      {stats.map((s, i) => (
        <div key={s.label} className={`-mb-px -mr-px border-b border-r border-line px-4 py-4 sm:px-5 ${n > 4 && n % 2 === 1 && i === n - 1 ? "col-span-2 lg:col-span-1" : ""}`}>
          <dt className="truncate text-[13px] text-ink-3">{s.label}</dt>
          <dd className="num mt-1 text-2xl font-medium leading-8">{s.value}</dd>
          <dd className="mt-0.5 min-h-5 text-[13px] text-ink-3">{s.change}{s.change && s.sub ? " " : ""}{s.sub}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The four numbers every overview shows under its figure, each against the dates before. */
export function trendStats(trend: Trend, cur: string, opts: { bonus?: boolean } = {}): Stat[] {
  const t = trend.total, b = trend.before;
  const stats: Stat[] = [
    { label: "Purchases", value: num(t.purchases), change: <Delta now={t.purchases} before={b?.purchases} /> },
    { label: "Units", value: num(t.units), change: <Delta now={t.units} before={b?.units} /> },
    { label: "Clicks", value: num(t.clicks), change: <Delta now={t.clicks} before={b?.clicks} /> },
    { label: "Conversion", value: conversion(t.purchases, t.clicks), change: <DeltaPoints now={[t.purchases, t.clicks]} before={b ? [b.purchases, b.clicks] : null} /> },
  ];
  if (opts.bonus && trend.bonus !== null) {
    stats.push({ label: "Brand Referral Bonus", value: money(trend.bonus, cur), change: <Delta now={trend.bonus} before={trend.bonusBefore} />, sub: trend.bonusBefore ? undefined : "team only" });
  }
  return stats;
}
