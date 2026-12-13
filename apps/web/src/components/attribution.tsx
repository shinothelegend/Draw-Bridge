/** Required wherever CoinGecko data appears. */
export function Attribution() {
  return (
    <a
      className="inline-flex min-h-11 items-center gap-2 text-[0.8125rem] text-bone-2 hover:text-bone"
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/coingecko.svg" alt="" width={20} height={20} />
      Data by CoinGecko API
    </a>
  );
}
