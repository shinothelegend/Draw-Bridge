/** Sky, sun, cloud and sea behind the glass. Decorative, so hidden from assistive technology. */

// One period is 720 units; each wave is drawn over two periods so it can slide by half.
const wave = (y: number, a: number) =>
  `M0 ${y} q90 -${a} 180 0 t180 0 t180 0 t180 0 t180 0 t180 0 t180 0 t180 0 V240 H0 Z`;

export function Scene() {
  return (
    <div className="scene" aria-hidden="true">
      <i className="sun" />
      <i className="cloud" style={{ top: "9rem", left: "6%" }} />
      <i className="cloud" style={{ top: "22rem", right: "18%", animationDelay: "-20s" }} />
      <i className="glow-coral" />
      <i className="glow-sea" />
      <svg className="waves" viewBox="0 0 1440 240" preserveAspectRatio="none">
        <path className="wave-a" d={wave(96, 34)} fill="rgb(86 190 214 / 0.2)" />
        <path className="wave-b" d={wave(142, 44)} fill="rgb(34 152 186 / 0.17)" />
        <path className="wave-a" d={wave(190, 30)} fill="rgb(20 120 160 / 0.14)" />
      </svg>
      {/* Edge refraction for the header glass. */}
      <svg width="0" height="0">
        <filter id="liquid" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.009 0.022" numOctaves="1" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="34" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
    </div>
  );
}
