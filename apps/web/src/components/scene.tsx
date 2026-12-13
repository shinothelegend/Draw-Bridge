/** Sun, clouds, sea and a palm island behind the glass. Decorative, so hidden from assistive technology. */

// One period is 720 units; each wave is drawn over two periods so it can slide by half.
const crest = (y: number, a: number) => `M0 ${y} q90 -${a} 180 0 t180 0 t180 0 t180 0 t180 0 t180 0 t180 0 t180 0`;
const sea = (y: number, a: number) => `${crest(y, a)} V240 H0 Z`;

function Wave({ className, y, a, fill }: { className: string; y: number; a: number; fill: string }) {
  return (
    <g className={className}>
      <path d={sea(y, a)} fill={fill} />
      <path d={crest(y, a)} fill="none" stroke="rgb(255 255 255 / 0.85)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
    </g>
  );
}

function Cloud({ className }: { className: string }) {
  return (
    <svg className={`cloud ${className}`} viewBox="0 0 220 96">
      <path d="M38 92a32 32 0 0 1-3-64 40 40 0 0 1 62-6 38 38 0 0 1 66 16 28 28 0 0 1 17 54z" fill="#fff" />
      <path d="M38 92h142a28 28 0 0 0 24-14H16a32 32 0 0 0 22 14z" fill="#e3f1fd" />
    </svg>
  );
}

export function Scene() {
  return (
    <div className="scene" aria-hidden="true">
      <svg className="sun" viewBox="-100 -100 200 200">
        <g className="rays" stroke="#ffc53d" strokeWidth="7" strokeLinecap="round">
          {Array.from({ length: 12 }, (_, i) => (
            <line key={i} x1="0" y1="-68" x2="0" y2={i % 2 ? -82 : -94} transform={`rotate(${i * 30})`} />
          ))}
        </g>
        <circle r="54" fill="#ffc53d" />
        <circle r="44" fill="#ffd86b" />
      </svg>
      <Cloud className="cloud-a" />
      <Cloud className="cloud-b" />
      <Cloud className="cloud-c" />

      <svg className="waves" viewBox="0 0 1440 240" preserveAspectRatio="none">
        <Wave className="wave-a" y={56} a={30} fill="#b4e6ee" />
        <Wave className="wave-b" y={104} a={38} fill="#90d8e6" />
      </svg>
      <svg className="waves waves-front" viewBox="0 0 1440 240" preserveAspectRatio="none">
        <Wave className="wave-a" y={196} a={30} fill="#6cc7db" />
      </svg>
      <div className="island">
        {/* eslint-disable @next/next/no-img-element */}
        <img src="/art/island.webp" alt="" width={960} height={800} />
        <img src="/art/island-crown-0.webp" alt="" width={960} height={800} className="crown crown-0" />
        <img src="/art/island-crown-1.webp" alt="" width={960} height={800} className="crown crown-1" />
        {/* eslint-enable @next/next/no-img-element */}
      </div>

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
