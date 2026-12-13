import { Accent } from "@/components/accent";
import type { Metadata } from "next";
import { Address, Empty, Nameplate } from "@/components/ui";
import { attestorSet, deployment } from "@/lib/server/data";

export const metadata: Metadata = { title: "Attestors" };
export const dynamic = "force-dynamic";

export default async function AttestorsPage() {
  const [set, d] = [await attestorSet(), deployment()];
  return (
    <>
      <h1 className="text-3xl">
        Who <Accent>signs</Accent>
      </h1>
      <p className="mt-2 mb-8 max-w-2xl text-ink-2">
        The keys whose signatures the oracle accepts. In this build the team runs all of them from one data pipeline, so the quorum guards against a lost or misused key, not against the team.
      </p>
      {set.attestors.length ? (
        <>
          <Nameplate
            readings={[
              { label: "Signatures required", value: `${set.threshold} of ${set.attestors.filter((a) => a.active).length}` },
              { label: "Registry", value: set.registry ? <Address value={set.registry} cluster={d.cluster} /> : "none" },
            ]}
          />
          <div className="scroll-x mt-6">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col" className="r">
                    Stake, SOL
                  </th>
                  <th scope="col">Standing</th>
                  <th scope="col" className="r">
                    Since slot
                  </th>
                </tr>
              </thead>
              <tbody>
                {set.attestors.map((a) => (
                  <tr key={a.key}>
                    <td>
                      <Address value={a.key} cluster={d.cluster} />
                    </td>
                    <td className="num r">{(Number(a.stakeLamports) / 1e9).toFixed(3)}</td>
                    <td className={a.slashed ? "text-raised" : a.active ? "text-open" : "text-sealed-text"}>
                      {a.slashed ? "Slashed" : a.active ? "Active" : "Leaving"}
                    </td>
                    <td className="num r">{a.sinceSlot}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-6 max-w-2xl text-[0.8125rem] text-ink-3">
            Signing two different values for the same token and measurement is provable on chain by anyone. The stake is taken and a tenth goes to the reporter.
          </p>
        </>
      ) : (
        <Empty line={`No registry on ${d.cluster} yet.`} />
      )}
    </>
  );
}
