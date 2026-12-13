import { Accent } from "@/components/accent";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExitPanel } from "@/components/exit-panel";
import { vaultList } from "@/lib/server/data";

export const metadata: Metadata = { title: "Redeem" };
export const dynamic = "force-dynamic";

export default async function ExitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { vaults, cluster } = await vaultList();
  const vault = vaults.find((v) => v.address === id);
  if (!vault) notFound();
  return (
    <>
      <p>
        <Link className="link" href={`/vaults/${vault.address}`}>
          {vault.name}
        </Link>
      </p>
      <h1 className="mt-1 text-3xl">
        <Accent>Redeem</Accent> shares
      </h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        Requests fill together when the epoch ends, at what the holdings would fetch if sold, pro rata when USDC is short.
      </p>
      <ExitPanel initial={vault} cluster={cluster} />
    </>
  );
}
