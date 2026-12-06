import type { ReactNode } from "react";

/** The column every app page sits in. */
export function Page({ children, className = "", width = "max-w-6xl" }: { children: ReactNode; className?: string; width?: string }) {
  return <div className={`mx-auto w-full ${width} px-4 py-6 md:px-8 md:py-8 ${className}`}>{children}</div>;
}

/** A section heading with an optional line of explanation and something on the right. */
export function SectionHead({ title, note, right }: { title: string; note?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="min-w-0">
        <h2 className="text-xl font-medium">{title}</h2>
        {note && <p className="mt-1 text-sm text-ink-3">{note}</p>}
      </div>
      {right}
    </div>
  );
}
