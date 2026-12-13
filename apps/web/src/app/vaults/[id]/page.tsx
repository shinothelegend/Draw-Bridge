import { Accent } from "@/components/accent";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActivityList } from "@/components/activity";
import { Section } from "@/components/ui";
import { VaultBoard } from "@/components/vault-board";
import { activity, vaultList } from "@/lib/server/data";

export const metadata: Metadata = { title: "Vault" };
export const dynamic = "force-dynamic";

export default async function VaultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { vaults, cluster } = await vaultList();
  const vault = vaults.find((v) => v.address === id);
  if (!vault) notFound();
  return (
    <>
      <VaultBoard initial={vault} cluster={cluster} />
      <Section
        title={
          <>
            Recent <Accent>activity</Accent>
          </>
        }
      >
        <ActivityList initial={await activity(30, vault.address)} cluster={cluster} vault={vault.address} />
      </Section>
    </>
  );
}
