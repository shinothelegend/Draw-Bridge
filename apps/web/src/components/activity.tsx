"use client";

import { ago } from "@/lib/format";
import type { ActivityItem } from "@/lib/types";
import { Address } from "./ui";
import { usePoll } from "./use-poll";

const KINDS: Record<string, string> = {
  snapshot: "Snapshot published",
  deleverage: "Deleveraged",
  settle: "Epoch settled",
  status: "State changed",
  transaction: "Transaction",
};

export function ActivityList({ initial, cluster, vault }: { initial: ActivityItem[]; cluster: string; vault?: string }) {
  const { data } = usePoll(`/api/activity${vault ? `?vault=${vault}` : ""}`, initial);
  if (!data.length) return <p className="plate p-4 text-ink-2">No transactions recorded yet.</p>;
  return (
    <ol className="plate max-h-96 overflow-auto overscroll-contain px-5 py-1 [&>li:last-child]:border-b-0">
      {data.map((a) => (
        <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-rule py-2">
          <span>
            {KINDS[a.kind] ?? a.kind}
            {a.detail && <span className="num text-ink-2"> {a.detail}</span>}
          </span>
          <span className="num flex gap-3 text-[0.8125rem] text-ink-3">
            {a.signature && <Address value={a.signature} cluster={cluster} kind="tx" />}
            <span suppressHydrationWarning>{ago(a.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
