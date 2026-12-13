"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Pops its content up like a window the first time it scrolls into view. The content is
 * visible without this, so nothing is lost if scripts or motion are off.
 */
export function Pop({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Already on screen when the page arrives: the page's own opening covers it.
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    el.style.opacity = "0";
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        el.style.opacity = "";
        el.animate([{ opacity: 0, transform: "translateY(3rem) scale(0.9)" }, { opacity: 1, transform: "none" }], {
          duration: 620,
          easing: "cubic-bezier(0.3, 1.32, 0.5, 1)",
        });
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    seen.observe(el);
    return () => {
      seen.disconnect();
      el.style.opacity = "";
    };
  }, []);
  return (
    <section ref={ref} className={className} id={id}>
      {children}
    </section>
  );
}
