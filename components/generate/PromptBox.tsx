"use client";
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { MENTION_SPLIT } from "@/lib/generate/models";

export type PromptHandle = { insert: (text: string) => void; focus: () => void };

/**
 * The prompt. Every "@Image2" in it is tinted: purple when that picture is attached, red when it is not,
 * so a prompt that names a picture nobody attached is obvious before any money is spent.
 *
 * How the tint works: a text box cannot colour part of its own text. So the box's text is made see-through
 * and an identical copy sits underneath it with the colours. Both use the same font, padding and width, and
 * the box grows with its text instead of scrolling, so the two can never slide apart.
 */
export const PromptBox = forwardRef<PromptHandle, {
  value: string; onChange: (v: string) => void; attached: number; max: number; placeholder: string; hint: string;
}>(function PromptBox({ value, onChange, attached, max, placeholder, hint }, ref) {
  const box = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus(),
    insert: (text: string) => {
      const el = box.current;
      if (!el) return onChange(value + text);
      const start = el.selectionStart ?? value.length, end = el.selectionEnd ?? value.length;
      const before = value.slice(0, start), after = value.slice(end);
      // keep a space either side so the name never glues itself to a word
      const lead = before && !/\s$/.test(before) ? " " : "";
      const trail = after && !/^[\s.,;:!?)]/.test(after) ? " " : "";
      const next = before + lead + text + trail + after;
      onChange(next);
      const caret = (before + lead + text + trail).length;
      requestAnimationFrame(() => { el.focus(); el.setSelectionRange(caret, caret); });
    },
  }), [value, onChange]);

  const shared = "block w-full whitespace-pre-wrap break-words px-3 py-2.5 text-sm leading-6";
  const parts = value.split(MENTION_SPLIT);
  return (
    <div className="rounded-lg border border-line-2 bg-bg focus-within:border-ink">
      <div className="max-h-[34vh] min-h-32 overflow-y-auto">
        <div className="relative">
          <div aria-hidden className={`${shared} pointer-events-none absolute inset-0 text-ink`}>
            {parts.map((part, i) => {
              if (i % 2 === 0) return <span key={i}>{part}</span>;
              const n = Number(part.replace(/\D/g, ""));
              const ok = n >= 1 && n <= attached;
              return <span key={i} className={`rounded-sm ${ok ? "bg-accent/20 text-accent" : "bg-rose/20 text-rose"}`}>{part}</span>;
            })}
            {/* a last empty line in the box has no height in the copy unless something sits on it */}
            {value.endsWith("\n") ? "​" : null}
          </div>
          <textarea
            ref={box}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            maxLength={max}
            rows={5}
            spellCheck={false}
            placeholder={placeholder}
            aria-label="Prompt"
            className={`${shared} relative min-h-32 resize-none overflow-hidden bg-transparent text-transparent caret-ink outline-none placeholder:text-ink-3`}
          />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-1.5 font-mono text-[11px] text-ink-3">
        <span>{hint}</span>
        <span className={value.length > max * 0.95 ? "text-amber" : ""}>{value.length.toLocaleString("en-US")} / {max.toLocaleString("en-US")}</span>
      </div>
    </div>
  );
});
