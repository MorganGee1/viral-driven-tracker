import { num, pctChange } from "@/lib/util";

/**
 * How a number moved against the dates before: "▲ 30%" in green, "▼ 9%" in red.
 * The arrow carries the direction as well as the colour. Renders nothing when there was nothing before.
 */
export function Delta({ now, before, className = "" }: { now: number; before: number | null | undefined; className?: string }) {
  const c = before === null || before === undefined ? null : pctChange(now, before);
  if (c === null) return null;
  const r = Math.round(c);
  const tone = r > 0 ? "text-up" : r < 0 ? "text-down" : "text-ink-3";
  return (
    <span className={`num whitespace-nowrap ${tone} ${className}`}>
      <span aria-hidden="true">{r > 0 ? "▲ " : r < 0 ? "▼ " : ""}</span>
      <span className="sr-only">{r > 0 ? "up " : r < 0 ? "down " : ""}</span>
      {num(Math.abs(r))}%
    </span>
  );
}

/** Conversion moves in points, not percent of a percent. */
export function DeltaPoints({ now, before, className = "" }: { now: [number, number]; before: [number, number] | null | undefined; className?: string }) {
  if (!before || !(before[1] > 0) || !(now[1] > 0)) return null;
  const d = (now[0] / now[1] - before[0] / before[1]) * 100;
  const r = Math.round(d * 100) / 100;
  const tone = r > 0 ? "text-up" : r < 0 ? "text-down" : "text-ink-3";
  return (
    <span className={`num whitespace-nowrap ${tone} ${className}`}>
      <span aria-hidden="true">{r > 0 ? "▲ " : r < 0 ? "▼ " : ""}</span>
      <span className="sr-only">{r > 0 ? "up " : r < 0 ? "down " : ""}</span>
      {Math.abs(r).toFixed(2)} pt
    </span>
  );
}
