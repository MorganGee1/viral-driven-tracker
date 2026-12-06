import { getBonus, getDailyTotals } from "@/lib/data";
import type { TrendPoint } from "@/components/app/HeroChart";
import {
  ZERO, addDays, addTotals, daySeries, fmtDay, money, num, previousWindow, todayLA, toneOf,
  type Period, type Tone, type Totals,
} from "@/lib/util";

/**
 * Everything the top of an overview shows: the total for the dates, the same total for the dates before,
 * which way it went, and one point per day for the chart behind the figure.
 */
export type Trend = {
  total: Totals;
  before: Totals | null;   // null when there is nothing sensible to compare with
  tone: Tone;              // sales against the dates before: this is what colours the chart
  compare: string | null;  // "previous 30 days", or "1 to 19 Oct"
  prev: { from: string; to: string } | null; // those earlier dates, for pages that break the comparison down further
  bonus: number | null;    // Brand Referral Bonus, team only. null when it was not asked for
  bonusBefore: number | null;
  points: TrendPoint[];
  max: number;
  summary: string;
};

type Scope = { product?: string; brand?: string };

export async function loadTrend(opts: {
  scope: Scope; period: Period; through: string | null; cur: string; heading: string;
  /** narrow to these links (one creator's, say). null or undefined means every link the person may see */
  linkIds?: string[] | null;
  /** also fetch Brand Referral Bonus. Team only: the database answers nothing to a creator */
  withBonus?: boolean;
}): Promise<Trend> {
  const { scope, period, through, cur, heading, linkIds } = opts;
  const today = todayLA();
  // the chart covers the chosen dates (the last 90 days for "all time"), stopping at the last day we hold numbers for
  const chartFrom = period.from ?? addDays(through ?? today, -89);
  const periodEnd = period.to && period.to < today ? period.to : today;
  const chartTo = through && through >= chartFrom && through < periodEnd ? through : periodEnd;
  // what these dates are compared with: the same days of the month before, or the same number of days straight before
  const prev = previousWindow(period, chartTo);

  const [daily, beforeDaily, bonus, bonusBefore] = await Promise.all([
    getDailyTotals({ ...scope, from: period.from, to: period.to }, linkIds),
    prev ? getDailyTotals({ ...scope, from: prev.from, to: prev.to }, linkIds) : null,
    opts.withBonus ? getBonus({ ...scope, from: period.from, to: period.to }) : null,
    opts.withBonus && prev ? getBonus({ ...scope, from: prev.from, to: prev.to }) : null,
  ]);
  const total = daily.reduce<Totals>(addTotals, ZERO);
  const beforeSum = beforeDaily ? beforeDaily.reduce<Totals>(addTotals, ZERO) : null;
  // only compare when the earlier dates actually had something in them
  const comparing = !!prev && !!beforeSum && (beforeSum.sales > 0 || beforeSum.clicks > 0);
  const before = comparing ? beforeSum : null;

  const byDay = new Map(daily.map((d) => [d.day, d]));
  const beforeByDay = new Map((beforeDaily ?? []).map((d) => [d.day, d]));
  const series = daySeries(chartFrom, chartTo);
  const raw = series.map((day, i) => {
    const bDay = comparing && prev && addDays(prev.from, i) <= prev.to ? addDays(prev.from, i) : null;
    return { day, d: byDay.get(day), bDay, was: bDay ? beforeByDay.get(bDay)?.sales ?? 0 : null };
  });
  // One creator's sales come a few a week: drawn day by day that is a row of spikes that says nothing about
  // which way things are going. When most days have no sales, the line is a 7-day average instead.
  // The reading for each day (move across the chart) is always that day's real numbers.
  const thin = raw.length >= 10 && raw.filter((r) => (r.d?.sales ?? 0) > 0).length < raw.length * 0.7;
  const smooth = (vals: number[]) => (thin ? vals.map((_, i) => { const w = vals.slice(Math.max(0, i - 6), i + 1); return w.reduce((a, b) => a + b, 0) / w.length; }) : vals);
  const plot = smooth(raw.map((r) => r.d?.sales ?? 0));
  const wasIdx = raw.map((r, i) => (r.was === null ? -1 : i)).filter((i) => i >= 0);
  const plotWas = smooth(wasIdx.map((i) => raw[i].was as number));
  const points: TrendPoint[] = raw.map(({ day, d, bDay, was }, i) => {
    const purchases = d?.purchases ?? 0;
    return {
      day, label: fmtDay(day), value: d?.sales ?? 0, text: money(d?.sales ?? 0, cur),
      sub: `${num(purchases)} ${purchases === 1 ? "purchase" : "purchases"}, ${num(d?.clicks ?? 0)} ${d?.clicks === 1 ? "click" : "clicks"}`,
      before: was, beforeText: bDay && was !== null ? `${fmtDay(bDay)}: ${money(was, cur)}` : null,
      plot: plot[i], plotBefore: was === null ? null : plotWas[wasIdx.indexOf(i)],
    };
  });
  const days = prev ? daySeries(prev.from, prev.to).length : 0;
  return {
    total, before,
    tone: toneOf(total.sales, before?.sales),
    compare: !comparing || !prev ? null : period.key === "30d" || period.key === "custom" ? `previous ${days} ${days === 1 ? "day" : "days"}` : prev.label,
    prev: comparing && prev ? { from: prev.from, to: prev.to } : null,
    bonus, bonusBefore: comparing ? bonusBefore : null,
    points,
    max: Math.max(0.01, ...points.map((p) => Math.max(p.plot, p.plotBefore ?? 0))),
    summary: `${heading}: ${money(total.sales, cur)} across ${points.length} ${points.length === 1 ? "day" : "days"}${period.from ? "" : ", last 90 days shown"}${thin ? ". The line is a 7-day average" : ""}. Use the arrow keys to read each day.`,
  };
}
