"use client";
import { useState } from "react";

export function CopyButton({ text, label = "Copy link", small = false, quiet = false }: { text: string; label?: string; small?: boolean; quiet?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // older browsers and in-app browsers (Instagram, Discord) block the clipboard API
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  }
  return (
    <button type="button" onClick={copy}
      className={`btn shrink-0 ${small ? "btn-sm" : ""} ${done ? "bg-ink text-bg" : quiet ? "bg-panel-2 text-ink hover:bg-line-2" : "bg-accent font-semibold text-bg hover:bg-[#5fe598]"}`}>
      {done ? "Copied" : label}
    </button>
  );
}
