import type { ReactNode } from "react";
import { Delta, DeltaPoints } from "@/components/app/Delta";
import { SalesChart } from "@/components/app/SalesChart";
import type { Trend } from "@/lib/trend";
import { conversion, fmtDay, money, moneyParts, num } from "@/lib/util";

export type Stat = { label: string; value: string; change?: ReactNode; sub?: string };

/**
 * The top of every overview, in reading order: the sales figure and what it did against the dates
 * before, the supporting numbers beside it, then the chart of sales per day underneath, where each
 * day can be read off.
 */
export function Hero({ label, cur, trend, through, filters, note, stats, size = "lg" }: {
  label: string;           // "Sales, last 30 days"
  cur: string;
  trend: Trend;
  through: string | null;
  filters?: ReactNode;     // the date dropdown and any other filter, top right
  note?: ReactNode;        // one quiet line under the comparison
  stats?: Stat[];          // the supporting numbers, listed beside the figure
  size?: "lg" | "md";
}) {
  const t = trend.total, b = trend.before;
  const m = moneyParts(t.sales, cur);
  // how wide the figure is, counted in digit widths, so a long amount still fits a phone
  const units = m.symbol.length * 0.5 + m.whole.replace(/,/g, "").length + (m.whole.match(/,/g)?.length ?? 0) * 0.45 + 1.45;
  const cap = size === "lg" ? "6.5rem" : "5rem";
  const diff = b ? t.sales - b.sales : 0;
  return (
    <section aria-label={label}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="text-[15px] text-ink-2">{label}</h1>
        {filters}
      </div>

      <div className={`mt-4 grid items-start gap-x-14 gap-y-6 ${stats?.length ? "lg:grid-cols-[minmax(0,1fr)_minmax(300px,400px)]" : ""}`}>
        <div className="min-w-0">
          <div className="figure flex items-baseline whitespace-nowrap" style={{ fontSize: `clamp(2.75rem, calc((100vw - 2rem) / ${(units * 0.56).toFixed(2)}), ${cap})` }}>
            <span className="mr-[0.06em] text-[0.55em] text-ink-2">{m.symbol}</span>
            <span>{m.whole}</span>
            <span className="text-[0.5em] text-ink-2">.{m.fraction}</span>
          </div>
          <p className="mt-4 text-[15px] leading-6">
            {b && trend.compare ? (
              <span className={trend.tone === "up" ? "text-up" : trend.tone === "down" ? "text-down" : "text-ink-2"}>
                <Delta now={t.sales} before={b.sales} className="font-medium" />
                {diff !== 0 ? <>, {money(Math.abs(diff), cur)} {diff > 0 ? "more" : "less"} than the {trend.compare}</> : <> on the {trend.compare}</>}
              </span>
            ) : (
              <span className="text-ink-2">{!through ? "No sales reported yet" : !(t.sales > 0) && !(t.clicks > 0) ? "Nothing sold in these dates" : "Nothing earlier to compare with yet"}</span>
            )}
          </p>
          {(through || note) && <p className="mt-1 text-sm text-ink-3">{through ? `Numbers up to ${fmtDay(through)}. ` : ""}{note}</p>}
        </div>
        {stats && stats.length > 0 && <Ledger stats={stats} />}
      </div>

      <div className="mt-7">
        <SalesChart points={trend.points} max={trend.max} ticks={trend.ticks} tone={trend.tone} form={trend.form} best={trend.best} jump={trend.jump} compare={trend.compare} summary={trend.summary} />
      </div>
    </section>
  );
}

/** The supporting numbers as a short list: name, amount, and how it moved. */
export function Ledger({ stats }: { stats: Stat[] }) {
  return (
    <dl className="divide-y divide-line border-y border-line">
      {stats.map((s) => (
        <div key={s.label} className="flex items-baseline gap-3 py-2.5">
          <dt className="min-w-0 flex-1 truncate text-sm text-ink-2">{s.label}</dt>
          <dd className="num text-base font-medium">{s.value}</dd>
          <dd className="w-20 shrink-0 text-right text-[13px] text-ink-3">{s.change ?? s.sub}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The same numbers laid across a page, for places with no figure beside them. */
export function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-8 gap-y-5 border-t border-line pt-5 sm:grid-cols-3 lg:grid-cols-5">
      {stats.map((s) => (
        <div key={s.label} className="min-w-0">
          <dt className="truncate text-[13px] text-ink-3">{s.label}</dt>
          <dd className="num mt-0.5 text-xl font-medium">{s.value}</dd>
          {(s.change || s.sub) && <dd className="text-[13px] text-ink-3">{s.change}{s.change && s.sub ? " " : ""}{s.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** The four numbers every overview shows beside its figure, each against the dates before. */
export function trendStats(trend: Trend, cur: string, opts: { bonus?: boolean } = {}): Stat[] {
  const t = trend.total, b = trend.before;
  const stats: Stat[] = [
    { label: "Purchases", value: num(t.purchases), change: <Delta now={t.purchases} before={b?.purchases} /> },
    { label: "Units", value: num(t.units), change: <Delta now={t.units} before={b?.units} /> },
    { label: "Clicks", value: num(t.clicks), change: <Delta now={t.clicks} before={b?.clicks} /> },
    { label: "Conversion", value: conversion(t.purchases, t.clicks), change: <DeltaPoints now={[t.purchases, t.clicks]} before={b ? [b.purchases, b.clicks] : null} /> },
  ];
  if (opts.bonus && trend.bonus !== null) {
    stats.push({ label: "Brand Referral Bonus", value: money(trend.bonus, cur), change: <Delta now={trend.bonus} before={trend.bonusBefore} />, sub: "team only" });
  }
  return stats;
}
