import { Accent } from "@/components/accent";
import type { Metadata } from "next";
import Link from "next/link";
import { WatchTable } from "@/components/watch-table";
import { watchlist } from "@/lib/server/data";

export const metadata: Metadata = { title: "Exit depth" };
export const dynamic = "force-dynamic";

export default async function DepthPage() {
  const data = await watchlist();
  return (
    <>
      <h1 className="text-3xl">
        Exit <Accent>depth</Accent>
      </h1>
      <p className="mt-2 mb-8 max-w-2xl text-ink-2">
        Dollars each token can be sold for before its price moves about 2%, measured from pool reserves.{" "}
        <Link className="link" href="/methodology">
          How it is computed
        </Link>
      </p>
      <WatchTable initial={data} />
    </>
  );
}
