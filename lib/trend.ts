import { getBonus, getDailyTotals } from "@/lib/data";
import type { TrendPoint } from "@/components/app/SalesChart";
import {
  ZERO, addDays, addTotals, daySeries, fmtDay, money, moneyShort, niceMax, num, previousWindow, todayLA, toneOf,
  type Period, type Tone, type Totals,
} from "@/lib/util";

/**
 * Everything the top of an overview shows: the total for the dates, the same total for the dates before,
 * which way it went, and one point per day for the chart under the figure.
 */
export type Trend = {
  total: Totals;
  before: Totals | null;   // null when there is nothing sensible to compare with
  tone: Tone;              // sales against the dates before: this is what colours the line
  compare: string | null;  // "previous 30 days", or "1 to 19 Oct"
  prev: { from: string; to: string } | null; // those earlier dates, for pages that break the comparison down further
  bonus: number | null;    // Brand Referral Bonus, team only. null when it was not asked for
  bonusBefore: number | null;
  points: TrendPoint[];
  max: number;             // a round number at or above the highest day, for the top of the chart
  ticks: { at: number; label: string }[];
  /** A line when most days have sales. Bars when they come a few a week (one creator's links): a line through mostly-zero days is a row of spikes nobody can read. */
  form: "line" | "bars";
  best: number | null;     // which point was the one best day (null when nothing sold, or when several days tie)
  jump: string | null;     // "Sat 14 Nov, up $812.40 on the day before": the biggest rise from one day to the next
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
  const longDay = (day: string) => fmtDay(day, { weekday: "short", day: "numeric", month: "short" });
  let best: number | null = null, jumpAt = -1, jumpBy = 0;
  const points: TrendPoint[] = daySeries(chartFrom, chartTo).map((day, i, all) => {
    const d = byDay.get(day);
    const value = d?.sales ?? 0;
    const bDay = comparing && prev && addDays(prev.from, i) <= prev.to ? addDays(prev.from, i) : null;
    const was = bDay ? beforeByDay.get(bDay)?.sales ?? 0 : null;
    const purchases = d?.purchases ?? 0;
    // how the day moved against the day before it: this is what "where did it jump" is asking
    const yesterday = i > 0 ? byDay.get(all[i - 1])?.sales ?? 0 : null;
    const step = yesterday === null ? null : Math.round((value - yesterday) * 100) / 100;
    if (value > 0 && (best === null || value > (byDay.get(all[best])?.sales ?? 0))) best = i;
    if (step !== null && step > jumpBy) { jumpBy = step; jumpAt = i; }
    return {
      day, label: fmtDay(day), long: longDay(day), value, text: money(value, cur),
      sub: `${num(purchases)} ${purchases === 1 ? "purchase" : "purchases"}, ${num(d?.clicks ?? 0)} ${d?.clicks === 1 ? "click" : "clicks"}`,
      step, stepText: step === null ? null : step === 0 ? "Same as the day before" : `${money(Math.abs(step), cur)} ${step > 0 ? "more" : "less"} than the day before`,
      before: was, beforeLabel: bDay ? fmtDay(bDay) : null, beforeText: bDay && was !== null ? money(was, cur) : null,
    };
  });
  const max = niceMax(Math.max(0, ...points.map((p) => Math.max(p.value, p.before ?? 0))));
  const selling = points.filter((p) => p.value > 0).length;
  const form = points.length >= 10 && selling < points.length * 0.7 ? "bars" : "line";
  const top = best === null ? 0 : points[best].value;
  const oneBest = best !== null && points.filter((p) => p.value === top).length === 1;
  const days = prev ? daySeries(prev.from, prev.to).length : 0;
  return {
    total, before,
    tone: toneOf(total.sales, before?.sales),
    compare: !comparing || !prev ? null : period.key === "30d" || period.key === "custom" ? `previous ${days} ${days === 1 ? "day" : "days"}` : prev.label,
    prev: comparing && prev ? { from: prev.from, to: prev.to } : null,
    bonus, bonusBefore: comparing ? bonusBefore : null,
    points,
    max,
    ticks: [0, max / 2, max].map((at) => ({ at, label: moneyShort(at, cur) })),
    form,
    best: oneBest ? best : null,
    jump: form === "line" && jumpAt > 0 && jumpBy > 0 ? `${points[jumpAt].long}, up ${money(jumpBy, cur)} on the day before` : null,
    summary: `${heading}: ${money(total.sales, cur)} across ${points.length} ${points.length === 1 ? "day" : "days"}${period.from ? "" : ", last 90 days shown"}. Use the arrow keys to read each day.`,
  };
}
