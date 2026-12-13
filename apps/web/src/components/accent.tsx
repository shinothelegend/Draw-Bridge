import type { ReactNode } from "react";

/** A coloured word: script face with a hand-drawn underline. */
export function Accent({ children }: { children: ReactNode }) {
  return (
    <span className="accent">
      {children}
      <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
        <path d="M2 9 C 24 3, 52 3, 70 6 S 92 9, 98 3" />
      </svg>
    </span>
  );
}
