"use client";

import { useEffect, useRef } from "react";
import QuickAdd from "@/components/QuickAdd";

const ID = "doem-capture";

/** The 560x64 global-capture window: the composer, and below it the project list while one is open. */
export default function CaptureWindow() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => window.doem?.resizeCapture?.(root.offsetHeight));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prev = [html.style.background, body.style.background];
    html.style.background = "transparent";
    body.style.background = "transparent";
    const refocus = () => document.getElementById(ID)?.focus();
    window.addEventListener("focus", refocus);
    return () => {
      window.removeEventListener("focus", refocus);
      html.style.background = prev[0];
      body.style.background = prev[1];
    };
  }, []);

  return (
    <div ref={rootRef} className="p-1.5">
      <QuickAdd
        id={ID}
        defaultScheduled={null}
        autoFocus
        saveOnWindowBlur
        dumpPreview={false}
        inlineSuggestions
        onSaved={({ stay }) => {
          window.doem?.captureSaved?.();
          if (!stay) window.doem?.closeCapture?.();
        }}
        onEscape={() => window.doem?.closeCapture?.()}
      />
    </div>
  );
}
