import type { Tone } from "@/lib/util";

const INK: Record<Tone, string> = { up: "text-up", down: "text-down", flat: "text-ink-2", none: "text-ink-2" };

/** A small sales-per-day line for a card. Same colour rule as the big chart: green up, red down. */
export function Spark({ values, tone, id, className = "h-16" }: { values: number[]; tone: Tone; id: string; className?: string }) {
  const max = Math.max(...values, 0);
  if (values.length < 2 || !(max > 0)) return <div className={className} />;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${92 - (v / max) * 84}`).join(" ");
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={`w-full ${INK[tone]} ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.24" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,100 ${pts} 100,100`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
