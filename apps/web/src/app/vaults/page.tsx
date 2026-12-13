import { Accent } from "@/components/accent";
import type { Metadata } from "next";
import Link from "next/link";
import { Empty, StaffGauge } from "@/components/ui";
import { usd } from "@/lib/format";
import { vaultList } from "@/lib/server/data";

export const metadata: Metadata = { title: "Vaults" };
export const dynamic = "force-dynamic";

export default async function VaultsPage() {
  const { vaults, cluster } = await vaultList();
  return (
    <>
      <h1 className="text-3xl">
        The <Accent>vaults</Accent>
      </h1>
      <p className="mt-2 mb-8 text-ink-2">Test USDC on {cluster}. Each limit below is checked by the program on every trade.</p>
      {vaults.length ? (
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Vault</th>
                <th scope="col" className="r">
                  NAV at spot
                </th>
                <th scope="col" className="r">
                  NAV at exit
                </th>
                <th scope="col" className="w-64">
                  Exit against spot
                </th>
                <th scope="col">Tokens</th>
              </tr>
            </thead>
            <tbody>
              {vaults.map((v) => (
                <tr key={v.address}>
                  <td>
                    <Link className="link inline-flex min-h-11 items-center" href={`/vaults/${v.address}`}>
                      {v.name}
                    </Link>
                  </td>
                  <td className="num r">{usd(v.spotNavE6)}</td>
                  <td className="num r">{usd(v.exitNavE6)}</td>
                  <td>
                    <StaffGauge
                      value={Number(v.exitNavE6)}
                      max={Number(v.spotNavE6)}
                      label={`Exit-NAV ${usd(v.exitNavE6)} of ${usd(v.spotNavE6)} at spot`}
                    />
                  </td>
                  <td>{v.positions.map((p) => p.symbol).join(", ") || "none"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty line={`No vault deployed on ${cluster} yet.`}>
          <p className="num text-[0.8125rem] text-ink-3">pnpm bootstrap</p>
        </Empty>
      )}
    </>
  );
}
