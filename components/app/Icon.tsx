/** The handful of line icons the app uses. 24 by 24 grid, drawn with the text colour. */
const PATHS = {
  home: "M4 11.2 12 4.5l8 6.7V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z",
  box: "M12 3.5 20 8v8l-8 4.5L4 16V8Zm0 8.5v8.5m8-12.5-8 4L4 8",
  people: "M9 11a3.25 3.25 0 1 0 0-6.5A3.25 3.25 0 0 0 9 11Zm-6 8.5c0-3 2.7-5 6-5s6 2 6 5M16 4.8a3.2 3.2 0 0 1 0 6m2.2 3.6c1.7.7 2.8 2.2 2.8 4.1",
  money: "M12 3.5v17M16.5 7.5c-.6-1.4-2.3-2.2-4.5-2.2-2.6 0-4.4 1.2-4.4 3.1 0 4.4 9.2 2 9.2 6.6 0 2-1.9 3.3-4.8 3.3-2.4 0-4.3-.9-5-2.5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  gear: "M4 7h9m4 0h3M4 12h3m4 0h9M4 17h11m4 0h1M15 5v4M9 10v4m8 1v4",
  chart: "M4 20V4m0 16h16M8 16v-4m4 4V8m4 8v-6",
  plus: "M12 5v14M5 12h14",
  chevrons: "m8 9.5 4-4 4 4m-8 5 4 4 4-4",
  chevron: "m6 9 6 6 6-6",
  check: "m5 12.5 4.5 4.5L19 7.5",
  out: "M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l4-4-4-4m4 4H4",
  play: "M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5Zm6 2.3v6.4l5-3.2Z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}
