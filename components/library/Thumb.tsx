"use client";
import { useEffect, useRef, useState } from "react";

/**
 * A video's still picture, 16 by 9. When there is none, or the host stops serving it, a plain tile with a
 * play mark shows instead, so a list never has a broken picture in it.
 */
export function Thumb({ src, className = "" }: { src: string | null; className?: string }) {
  const [bad, setBad] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // a picture that failed before the page woke up never tells us: ask it
  useEffect(() => { const el = img.current; if (el && el.complete && el.naturalWidth === 0) setBad(true); }, [src]);
  return (
    <div className={`relative aspect-video shrink-0 overflow-hidden rounded-lg bg-panel-2 ${className}`}>
      {src && !bad ? (
        <img ref={img} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-ink-3">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.6v12.8a.6.6 0 0 0 .92.5l10-6.4a.6.6 0 0 0 0-1l-10-6.4A.6.6 0 0 0 8 5.6Z" /></svg>
        </div>
      )}
    </div>
  );
}
