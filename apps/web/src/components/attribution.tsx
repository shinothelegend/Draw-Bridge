/** Required wherever CoinGecko data appears. Logos are the official files, unmodified. */
const SOURCES = [
  { href: "https://www.coingecko.com/en/api", logo: "/coingecko.svg", text: "Data by CoinGecko API" },
  { href: "https://www.geckoterminal.com", logo: "/geckoterminal.svg", text: "On-chain data by GeckoTerminal" },
] as const;

export function Attribution() {
  return (
    <span className="flex flex-wrap items-center gap-x-6">
      {SOURCES.map((s) => (
        <a
          key={s.href}
          className="inline-flex min-h-11 items-center gap-2 text-[0.8125rem] text-bone-2 hover:text-bone"
          href={s.href}
          target="_blank"
          rel="noreferrer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={s.logo} alt="" width={20} height={20} />
          {s.text}
        </a>
      ))}
    </span>
  );
}
