"use client";

import { useEffect, useRef } from "react";

const CLICKABLE = "a[href],button:not(:disabled),[role='button'],label[for],summary";
const TYPING = "input,textarea,select,dialog";

/**
 * Pointer effects for mice and trackpads: the custom cursor, the pull on buttons and the
 * highlight on glass. Nothing runs for touch or for people who ask for reduced motion.
 */
export function Cursor() {
  const dot = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const d = dot.current!;
    const r = ring.current!;
    const root = document.documentElement;
    let x = -100, y = -100, rx = -100, ry = -100;
    let frame = 0;
    let last = 0;
    let pulled: HTMLElement | null = null;

    const release = () => {
      pulled?.style.removeProperty("--tx");
      pulled?.style.removeProperty("--ty");
      pulled = null;
    };

    // The ring closes the gap at the same rate whatever the refresh rate.
    const follow = (now: number) => {
      const k = 1 - Math.exp(-Math.min(64, now - last) / 55);
      last = now;
      rx += (x - rx) * k;
      ry += (y - ry) * k;
      r.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      frame = Math.abs(x - rx) + Math.abs(y - ry) > 0.1 ? requestAnimationFrame(follow) : 0;
    };

    const show = (on: boolean) => {
      root.classList.toggle("has-cursor", on);
      d.style.opacity = r.style.opacity = on ? "1" : "0";
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (x < 0) {
        rx = e.clientX;
        ry = e.clientY;
      }
      x = e.clientX;
      y = e.clientY;
      d.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(follow);
      }

      const target = e.target as Element;
      const typing = !!target.closest(TYPING);
      show(true);
      d.style.opacity = r.style.opacity = typing ? "0" : "1";
      r.dataset.state = target.closest(CLICKABLE) ? "over" : "";

      const glass = target.closest<HTMLElement>(".plate");
      if (glass) {
        const box = glass.getBoundingClientRect();
        glass.style.setProperty("--mx", `${x - box.left}px`);
        glass.style.setProperty("--my", `${y - box.top}px`);
      }

      const button = target.closest<HTMLElement>(".btn:not(:disabled)");
      if (button !== pulled) release();
      if (button) {
        const box = button.getBoundingClientRect();
        button.style.setProperty("--tx", `${(x - box.left - box.width / 2) * 0.16}px`);
        button.style.setProperty("--ty", `${(y - box.top - box.height / 2) * 0.28}px`);
        pulled = button;
      }
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      r.dataset.down = "true";
      ripple.current?.animate(
        [
          { opacity: 0.8, transform: `translate3d(${e.clientX}px, ${e.clientY}px, 0) scale(0.3)` },
          { opacity: 0, transform: `translate3d(${e.clientX}px, ${e.clientY}px, 0) scale(1.7)` },
        ],
        { duration: 420, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
    };
    const up = () => (r.dataset.down = "false");
    const leave = () => {
      show(false);
      release();
    };

    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    root.addEventListener("mouseleave", leave);
    window.addEventListener("blur", leave);
    return () => {
      cancelAnimationFrame(frame);
      leave();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      root.removeEventListener("mouseleave", leave);
      window.removeEventListener("blur", leave);
    };
  }, []);

  return (
    <div aria-hidden="true">
      <div ref={ring} className="cursor-ring">
        <span />
      </div>
      <div ref={dot} className="cursor-dot" />
      <div ref={ripple} className="cursor-ripple" />
    </div>
  );
}
